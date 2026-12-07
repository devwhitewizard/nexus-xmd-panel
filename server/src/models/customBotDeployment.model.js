const { query } = require('../config/db');

async function findById(id) {
  const result = await query('SELECT * FROM custom_bot_deployments WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function findByIdAndUserId(id, userId) {
  const result = await query(
    'SELECT * FROM custom_bot_deployments WHERE id = $1 AND user_id = $2',
    [id, userId]
  );
  return result.rows[0] || null;
}

async function findByUserId(userId, { limit = 50, offset = 0 } = {}) {
  const result = await query(
    `SELECT d.*, cb.name AS bot_name, cb.slug AS bot_slug,
            v.version_number, v.version_label
     FROM custom_bot_deployments d
     JOIN custom_bots cb ON cb.id = d.bot_id
     JOIN custom_bot_versions v ON v.id = d.version_id
     WHERE d.user_id = $1
     ORDER BY d.created_at DESC
     LIMIT $2 OFFSET $3`,
    [userId, limit, offset]
  );
  return result.rows;
}

async function findAllAdmin({ status = null, userId = null, limit = 100, offset = 0 } = {}) {
  const conditions = [];
  const values = [];
  if (status) {
    values.push(status);
    conditions.push(`d.status = $${values.length}`);
  }
  if (userId) {
    values.push(userId);
    conditions.push(`d.user_id = $${values.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  values.push(limit, offset);
  const result = await query(
    `SELECT d.*, cb.name AS bot_name, cb.slug AS bot_slug,
            v.version_number, v.version_label, u.username, u.email
     FROM custom_bot_deployments d
     JOIN custom_bots cb ON cb.id = d.bot_id
     JOIN custom_bot_versions v ON v.id = d.version_id
     JOIN users u ON u.id = d.user_id
     ${where}
     ORDER BY d.created_at DESC
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values
  );
  return result.rows;
}

async function updateStatus(id, {
  status,
  externalRuntimeId = null,
  runtimeMetadata = null,
  errorCode = null,
  errorMessage = null,
}) {
  const result = await query(
    `UPDATE custom_bot_deployments
     SET status = COALESCE($2, status),
         external_runtime_id = COALESCE($3, external_runtime_id),
         runtime_metadata = COALESCE($4, runtime_metadata),
         error_code = $5,
         error_message = $6,
         last_status_at = NOW(),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      status,
      externalRuntimeId,
      runtimeMetadata ? JSON.stringify(runtimeMetadata) : null,
      errorCode,
      errorMessage,
    ]
  );
  return result.rows[0] || null;
}

module.exports = {
  findById,
  findByIdAndUserId,
  findByUserId,
  findAllAdmin,
  updateStatus,
};
