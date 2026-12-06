const { query } = require('../config/db');
const { redactSensitive } = require('../utils/logger');

async function createAuditLog({
  userId = null,
  action,
  resourceType,
  resourceId = null,
  ipAddress = null,
  userAgent = null,
  status = 'success',
  details = {},
}) {
  const result = await query(
    `INSERT INTO audit_logs (
       user_id, action, resource_type, resource_id, ip_address, user_agent, status, details
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      userId,
      action,
      resourceType,
      resourceId ? String(resourceId) : null,
      ipAddress,
      userAgent,
      status,
      JSON.stringify(redactSensitive(details || {})),
    ]
  );
  return result.rows[0];
}

async function listAuditLogs({
  userId = null,
  action = null,
  resourceType = null,
  status = null,
  from = null,
  to = null,
  search = null,
  limit = 100,
  offset = 0,
} = {}) {
  const conditions = [];
  const values = [];

  if (userId) {
    values.push(userId);
    conditions.push(`user_id = $${values.length}`);
  }
  if (action) {
    values.push(action);
    conditions.push(`action = $${values.length}`);
  }
  if (resourceType) {
    values.push(resourceType);
    conditions.push(`resource_type = $${values.length}`);
  }
  if (status) {
    values.push(status);
    conditions.push(`status = $${values.length}`);
  }
  if (from) {
    values.push(from);
    conditions.push(`created_at >= $${values.length}`);
  }
  if (to) {
    values.push(to);
    conditions.push(`created_at <= $${values.length}`);
  }
  if (search) {
    values.push(`%${search}%`);
    const idx = values.length;
    conditions.push(`(action ILIKE $${idx} OR resource_type ILIKE $${idx} OR resource_id ILIKE $${idx})`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const listValues = [...values, limit, offset];

  const result = await query(
    `SELECT * FROM audit_logs ${whereClause} ORDER BY created_at DESC LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues
  );
  return result.rows;
}

module.exports = {
  createAuditLog,
  listAuditLogs,
};

