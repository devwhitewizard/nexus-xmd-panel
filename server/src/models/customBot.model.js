const { query, withTransaction } = require('../config/db');

const PUBLIC_BOT_COLUMNS = `
  cb.id, cb.name, cb.slug, cb.description, cb.category, cb.icon_url,
  cb.status, cb.is_available, cb.runtime_type, cb.runtime_version, cb.entry_point,
  cb.current_version_id, cb.min_cpu_millicores, cb.min_memory_mb, cb.min_storage_mb,
  cb.selling_price, cb.currency, cb.published_at, cb.created_at, cb.updated_at
`;

async function createBot(data) {
  const result = await query(
    `INSERT INTO custom_bots (
       name, slug, description, category, icon_url, status, is_available,
       runtime_type, runtime_version, entry_point, min_cpu_millicores,
       min_memory_mb, min_storage_mb, selling_price, currency,
       internal_cost_estimate, created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
     RETURNING *`,
    [
      data.name,
      data.slug,
      data.description || null,
      data.category || 'general',
      data.iconUrl || null,
      data.status || 'draft',
      data.isAvailable !== undefined ? Boolean(data.isAvailable) : true,
      data.runtimeType || 'nodejs',
      data.runtimeVersion || '20',
      data.entryPoint || 'index.js',
      data.minCpuMillicores ?? 250,
      data.minMemoryMb ?? 256,
      data.minStorageMb ?? 512,
      data.sellingPrice ?? 0,
      data.currency || 'KES',
      data.internalCostEstimate ?? 0,
      data.createdBy || null,
    ]
  );
  return result.rows[0];
}

async function findById(id) {
  const result = await query('SELECT * FROM custom_bots WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function findBySlug(slug) {
  const result = await query('SELECT * FROM custom_bots WHERE slug = $1', [slug]);
  return result.rows[0] || null;
}

async function findAllAdmin({ status = null, category = null, limit = 100, offset = 0 } = {}) {
  const conditions = [];
  const values = [];
  if (status) {
    values.push(status);
    conditions.push(`status = $${values.length}`);
  }
  if (category) {
    values.push(category);
    conditions.push(`category = $${values.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  values.push(limit, offset);
  const result = await query(
    `SELECT * FROM custom_bots ${where} ORDER BY created_at DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values
  );
  return result.rows;
}

async function findPublishedPublic({ category = null, limit = 100, offset = 0 } = {}) {
  const conditions = [`cb.status = 'published'`, `cb.is_available = TRUE`, `cb.current_version_id IS NOT NULL`];
  const values = [];
  if (category) {
    values.push(category);
    conditions.push(`cb.category = $${values.length}`);
  }
  values.push(limit, offset);
  const result = await query(
    `SELECT ${PUBLIC_BOT_COLUMNS},
            v.version_number AS current_version_number,
            v.version_label AS current_version_label,
            v.selling_price_override,
            v.currency_override
     FROM custom_bots cb
     JOIN custom_bot_versions v ON v.id = cb.current_version_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY cb.created_at DESC
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values
  );
  return result.rows;
}

async function findPublishedByIdPublic(id) {
  const result = await query(
    `SELECT ${PUBLIC_BOT_COLUMNS},
            v.version_number AS current_version_number,
            v.version_label AS current_version_label,
            v.selling_price_override,
            v.currency_override
     FROM custom_bots cb
     JOIN custom_bot_versions v ON v.id = cb.current_version_id
     WHERE cb.id = $1 AND cb.status = 'published' AND cb.is_available = TRUE`,
    [id]
  );
  return result.rows[0] || null;
}

async function updateBot(id, fields) {
  const allowed = {
    name: 'name',
    slug: 'slug',
    description: 'description',
    category: 'category',
    iconUrl: 'icon_url',
    status: 'status',
    isAvailable: 'is_available',
    runtimeType: 'runtime_type',
    runtimeVersion: 'runtime_version',
    entryPoint: 'entry_point',
    currentVersionId: 'current_version_id',
    minCpuMillicores: 'min_cpu_millicores',
    minMemoryMb: 'min_memory_mb',
    minStorageMb: 'min_storage_mb',
    sellingPrice: 'selling_price',
    currency: 'currency',
    internalCostEstimate: 'internal_cost_estimate',
    publishedAt: 'published_at',
  };

  const sets = [];
  const values = [id];
  for (const [key, col] of Object.entries(allowed)) {
    if (fields[key] !== undefined) {
      values.push(fields[key]);
      sets.push(`${col} = $${values.length}`);
    }
  }
  if (sets.length === 0) return findById(id);

  sets.push('updated_at = NOW()');
  const result = await query(
    `UPDATE custom_bots SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
    values
  );
  return result.rows[0] || null;
}

async function publishBotWithVersion(botId, versionId) {
  return withTransaction(async (client) => {
    await client.query(
      `UPDATE custom_bot_versions
       SET status = 'published', published_at = COALESCE(published_at, NOW())
       WHERE id = $1 AND bot_id = $2`,
      [versionId, botId]
    );
    const res = await client.query(
      `UPDATE custom_bots
       SET status = 'published',
           current_version_id = $2,
           published_at = COALESCE(published_at, NOW()),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [botId, versionId]
    );
    return res.rows[0] || null;
  });
}

module.exports = {
  createBot,
  findById,
  findBySlug,
  findAllAdmin,
  findPublishedPublic,
  findPublishedByIdPublic,
  updateBot,
  publishBotWithVersion,
};

