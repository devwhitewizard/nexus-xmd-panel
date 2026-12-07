const { env } = require('../../config/env');
const customBotModel = require('../../models/customBot.model');
const versionModel = require('../../models/customBotVersion.model');
const auditLogModel = require('../../models/auditLog.model');
const { validateZipArchive } = require('../../utils/zipValidator');
const { saveArchiveBuffer, archiveExists } = require('../../utils/privateStorage');
const { getRuntimeAdapter } = require('./runtimeAdapter');
const {
  BadRequestError,
  ConflictError,
  NotFoundError,
} = require('../../utils/errors');

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

function sanitizePublicBot(row) {
  if (!row) return null;
  const effectivePrice = row.selling_price_override !== null && row.selling_price_override !== undefined
    ? Number(row.selling_price_override)
    : Number(row.selling_price);
  const effectiveCurrency = row.currency_override || row.currency;
  const runtime = getRuntimeAdapter();

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    category: row.category,
    icon_url: row.icon_url,
    status: row.status,
    is_available: row.is_available,
    runtime_type: row.runtime_type,
    runtime_version: row.runtime_version,
    entry_point: row.entry_point,
    current_version_id: row.current_version_id,
    current_version_number: row.current_version_number ?? null,
    current_version_label: row.current_version_label ?? null,
    min_resources: {
      cpu_millicores: row.min_cpu_millicores,
      memory_mb: row.min_memory_mb,
      storage_mb: row.min_storage_mb,
    },
    selling_price: effectivePrice,
    currency: effectiveCurrency,
    deployment_available: runtime.isAvailable(),
    deployment_runtime_key: runtime.key,
    published_at: row.published_at,
  };
}

function sanitizeVersionForAdmin(version, hasArtifact = null) {
  return {
    id: version.id,
    bot_id: version.bot_id,
    version_number: version.version_number,
    version_label: version.version_label,
    status: version.status,
    runtime_type: version.runtime_type,
    runtime_version: version.runtime_version,
    entry_point: version.entry_point,
    archive_format: version.archive_format,
    original_filename: version.original_filename,
    file_size_bytes: Number(version.file_size_bytes),
    uncompressed_size_bytes: Number(version.uncompressed_size_bytes),
    file_count: version.file_count,
    sha256_checksum: version.sha256_checksum,
    manifest_summary: version.manifest_summary,
    selling_price_override: version.selling_price_override !== null ? Number(version.selling_price_override) : null,
    currency_override: version.currency_override,
    artifact_present: hasArtifact,
    uploaded_by: version.uploaded_by,
    published_at: version.published_at,
    created_at: version.created_at,
  };
}

async function createBot(adminUser, payload, reqMeta = {}) {
  const slug = slugify(payload.slug || payload.name);
  if (!slug) {
    throw new BadRequestError('A valid bot name or slug is required', {}, 'INVALID_SLUG');
  }

  const existing = await customBotModel.findBySlug(slug);
  if (existing) {
    throw new ConflictError(`A custom bot with slug "${slug}" already exists`, { slug }, 'DUPLICATE_BOT_SLUG');
  }

  const bot = await customBotModel.createBot({
    ...payload,
    slug,
    status: 'draft',
    createdBy: adminUser.id,
  });

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'CUSTOM_BOT_CREATED',
    resourceType: 'custom_bot',
    resourceId: bot.id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    details: { slug: bot.slug, runtimeType: bot.runtime_type },
  });

  return bot;
}

async function listBotsAdmin(filters = {}) {
  const bots = await customBotModel.findAllAdmin(filters);
  const runtime = getRuntimeAdapter();
  return bots.map((b) => ({
    ...b,
    deployment_available: runtime.isAvailable(),
    deployment_runtime_key: runtime.key,
  }));
}

async function getBotAdmin(botId) {
  const bot = await customBotModel.findById(botId);
  if (!bot) {
    throw new NotFoundError('Custom bot not found', {}, 'CUSTOM_BOT_NOT_FOUND');
  }
  const versions = await versionModel.findByBotId(bot.id);
  const runtime = getRuntimeAdapter();
  return {
    bot: {
      ...bot,
      deployment_available: runtime.isAvailable(),
      deployment_runtime_key: runtime.key,
    },
    versions: versions.map((v) => sanitizeVersionForAdmin(v)),
  };
}

async function updateBot(adminUser, botId, updates, reqMeta = {}) {
  const existing = await customBotModel.findById(botId);
  if (!existing) {
    throw new NotFoundError('Custom bot not found', {}, 'CUSTOM_BOT_NOT_FOUND');
  }

  if (updates.slug && updates.slug !== existing.slug) {
    const slug = slugify(updates.slug);
    const conflict = await customBotModel.findBySlug(slug);
    if (conflict && conflict.id !== botId) {
      throw new ConflictError(`Slug "${slug}" is already in use`, { slug }, 'DUPLICATE_BOT_SLUG');
    }
    updates.slug = slug;
  }

  const updated = await customBotModel.updateBot(botId, updates);

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'CUSTOM_BOT_UPDATED',
    resourceType: 'custom_bot',
    resourceId: botId,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    details: { updatedFields: Object.keys(updates) },
  });

  return updated;
}

async function uploadBotSourceVersion(adminUser, botId, {
  archiveBuffer,
  originalFilename = 'source.zip',
  versionLabel = null,
  runtimeType = null,
  runtimeVersion = null,
  entryPoint = null,
  sellingPriceOverride = null,
  currencyOverride = null,
}, reqMeta = {}) {
  const bot = await customBotModel.findById(botId);
  if (!bot) {
    throw new NotFoundError('Custom bot not found', {}, 'CUSTOM_BOT_NOT_FOUND');
  }
  if (bot.status === 'archived') {
    throw new BadRequestError('Cannot upload source versions to an archived bot', {}, 'BOT_ARCHIVED');
  }

  const effectiveRuntimeType = runtimeType || bot.runtime_type;
  const effectiveRuntimeVersion = runtimeVersion || bot.runtime_version;
  const effectiveEntryPoint = entryPoint || bot.entry_point;

  const validated = validateZipArchive(archiveBuffer, {
    maxUploadBytes: env.customBots.maxUploadBytes,
    maxUncompressedBytes: env.customBots.maxUncompressedBytes,
    maxFiles: env.customBots.maxFiles,
    entryPoint: effectiveEntryPoint,
  });

  const nextVersionNumber = await versionModel.getNextVersionNumber(bot.id);
  const label = versionLabel ? String(versionLabel).trim() : `1.0.${nextVersionNumber - 1}`;

  const existingVersions = await versionModel.findByBotId(bot.id);
  if (existingVersions.some((v) => v.version_label === label)) {
    throw new ConflictError(`Version label "${label}" already exists for this bot`, { versionLabel: label }, 'DUPLICATE_VERSION_LABEL');
  }

  const { storageKey } = await saveArchiveBuffer(bot.id, nextVersionNumber, archiveBuffer);

  const version = await versionModel.createVersion({
    botId: bot.id,
    versionNumber: nextVersionNumber,
    versionLabel: label,
    status: 'draft',
    runtimeType: effectiveRuntimeType,
    runtimeVersion: effectiveRuntimeVersion,
    entryPoint: effectiveEntryPoint,
    archiveFormat: 'zip',
    originalFilename: String(originalFilename || 'source.zip').slice(0, 255),
    storageKey,
    fileSizeBytes: validated.fileSizeBytes,
    uncompressedSizeBytes: validated.uncompressedSizeBytes,
    fileCount: validated.fileCount,
    sha256Checksum: validated.sha256Checksum,
    manifestSummary: {
      entryPointVerified: validated.entryPointVerified,
      files: validated.files,
    },
    sellingPriceOverride,
    currencyOverride,
    uploadedBy: adminUser.id,
  });

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'CUSTOM_BOT_VERSION_UPLOADED',
    resourceType: 'custom_bot_version',
    resourceId: version.id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    details: {
      botId: bot.id,
      versionNumber: version.version_number,
      versionLabel: version.version_label,
      sha256: version.sha256_checksum,
      fileCount: version.file_count,
    },
  });

  return sanitizeVersionForAdmin(version, true);
}

async function publishBot(adminUser, botId, { versionId = null } = {}, reqMeta = {}) {
  const bot = await customBotModel.findById(botId);
  if (!bot) {
    throw new NotFoundError('Custom bot not found', {}, 'CUSTOM_BOT_NOT_FOUND');
  }
  if (bot.status === 'archived') {
    throw new BadRequestError('Archived bots cannot be published', {}, 'BOT_ARCHIVED');
  }

  const targetVersionId = versionId || bot.current_version_id;
  if (!targetVersionId) {
    throw new BadRequestError('A source version must be uploaded and selected before publishing', {}, 'VERSION_REQUIRED');
  }

  const version = await versionModel.findById(targetVersionId);
  if (!version || version.bot_id !== bot.id) {
    throw new NotFoundError('Bot version not found for this bot', {}, 'VERSION_NOT_FOUND');
  }

  const published = await customBotModel.publishBotWithVersion(bot.id, version.id);

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'CUSTOM_BOT_PUBLISHED',
    resourceType: 'custom_bot',
    resourceId: bot.id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    details: { versionId: version.id, versionNumber: version.version_number },
  });

  return published;
}

async function unpublishBot(adminUser, botId, reqMeta = {}) {
  const bot = await customBotModel.findById(botId);
  if (!bot) {
    throw new NotFoundError('Custom bot not found', {}, 'CUSTOM_BOT_NOT_FOUND');
  }
  const updated = await customBotModel.updateBot(botId, { status: 'draft' });
  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'CUSTOM_BOT_UNPUBLISHED',
    resourceType: 'custom_bot',
    resourceId: botId,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
  });
  return updated;
}

async function setBotAvailability(adminUser, botId, isAvailable, reqMeta = {}) {
  const bot = await customBotModel.findById(botId);
  if (!bot) {
    throw new NotFoundError('Custom bot not found', {}, 'CUSTOM_BOT_NOT_FOUND');
  }
  const updated = await customBotModel.updateBot(botId, {
    isAvailable: Boolean(isAvailable),
    status: !isAvailable && bot.status === 'published' ? 'disabled' : isAvailable && bot.status === 'disabled' ? 'published' : bot.status,
  });
  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: isAvailable ? 'CUSTOM_BOT_ENABLED' : 'CUSTOM_BOT_DISABLED',
    resourceType: 'custom_bot',
    resourceId: botId,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
  });
  return updated;
}

async function archiveBot(adminUser, botId, reqMeta = {}) {
  const bot = await customBotModel.findById(botId);
  if (!bot) {
    throw new NotFoundError('Custom bot not found', {}, 'CUSTOM_BOT_NOT_FOUND');
  }
  const updated = await customBotModel.updateBot(botId, {
    status: 'archived',
    isAvailable: false,
  });
  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'CUSTOM_BOT_ARCHIVED',
    resourceType: 'custom_bot',
    resourceId: botId,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
  });
  return updated;
}

async function getVersionStatusAdmin(botId, versionId) {
  const version = await versionModel.findById(versionId);
  if (!version || version.bot_id !== botId) {
    throw new NotFoundError('Custom bot version not found', {}, 'VERSION_NOT_FOUND');
  }
  const exists = await archiveExists(version.storage_key);
  return sanitizeVersionForAdmin(version, exists);
}

async function listPublicBots(filters = {}) {
  const rows = await customBotModel.findPublishedPublic(filters);
  return rows.map(sanitizePublicBot);
}

async function getPublicBot(botId) {
  const row = await customBotModel.findPublishedByIdPublic(botId);
  if (!row) {
    throw new NotFoundError('Custom bot not found or unavailable', {}, 'CUSTOM_BOT_NOT_FOUND');
  }
  return sanitizePublicBot(row);
}

module.exports = {
  createBot,
  listBotsAdmin,
  getBotAdmin,
  updateBot,
  uploadBotSourceVersion,
  publishBot,
  unpublishBot,
  setBotAvailability,
  archiveBot,
  getVersionStatusAdmin,
  listPublicBots,
  getPublicBot,
};

