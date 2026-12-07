const { query } = require('../config/db');

async function getNextVersionNumber(botId) {
  const result = await query(
    'SELECT COALESCE(MAX(version_number), 0) + 1 AS next_version FROM custom_bot_versions WHERE bot_id = $1',
    [botId]
  );
  return Number(result.rows[0]?.next_version || 1);
}

async function createVersion(data) {
  const result = await query(
    `INSERT INTO custom_bot_versions (
       bot_id, version_number, version_label, status, runtime_type, runtime_version,
       entry_point, archive_format, original_filename, storage_key,
       file_size_bytes, uncompressed_size_bytes, file_count, sha256_checksum,
       manifest_summary, selling_price_override, currency_override, uploaded_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     RETURNING *`,
    [
      data.botId,
      data.versionNumber,
      data.versionLabel,
      data.status || 'draft',
      data.runtimeType,
      data.runtimeVersion,
      data.entryPoint,
      data.archiveFormat || 'zip',
      data.originalFilename,
      data.storageKey,
      data.fileSizeBytes,
      data.uncompressedSizeBytes,
      data.fileCount,
      data.sha256Checksum,
      JSON.stringify(data.manifestSummary || {}),
      data.sellingPriceOverride ?? null,
      data.currencyOverride || null,
      data.uploadedBy || null,
    ]
  );
  return result.rows[0];
}

async function findById(id) {
  const result = await query('SELECT * FROM custom_bot_versions WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function findByBotId(botId) {
  const result = await query(
    'SELECT * FROM custom_bot_versions WHERE bot_id = $1 ORDER BY version_number DESC',
    [botId]
  );
  return result.rows;
}

async function updateStatus(id, status) {
  const result = await query(
    `UPDATE custom_bot_versions
     SET status = $2,
         published_at = CASE WHEN $2 = 'published' THEN COALESCE(published_at, NOW()) ELSE published_at END
     WHERE id = $1
     RETURNING *`,
    [id, status]
  );
  return result.rows[0] || null;
}

module.exports = {
  getNextVersionNumber,
  createVersion,
  findById,
  findByBotId,
  updateStatus,
};

