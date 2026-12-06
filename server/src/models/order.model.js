const { query } = require('../config/db');
const { redactSensitive } = require('../utils/logger');

async function createOrder({
  userId,
  botId = null,
  packageId = null,
  providerKey = null,
  connectionId = null,
  providerAssignmentSnapshot = null,
  serviceType,
  bwmOrderRef = null,
  status = 'pending',
  days = null,
  chargedXd = null,
  balanceAfter = null,
  requestPayload = {},
  bwmResponse = {},
  errorMessage = null,
}) {
  const result = await query(
    `INSERT INTO orders (
       user_id, bot_id, package_id, provider_key, connection_id, provider_assignment_snapshot,
       service_type, bwm_order_ref, status, days,
       charged_xd, balance_after, request_payload, bwm_response, error_message
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
     RETURNING *`,
    [
      userId,
      botId,
      packageId,
      providerKey,
      connectionId,
      providerAssignmentSnapshot ? JSON.stringify(providerAssignmentSnapshot) : null,
      serviceType,
      bwmOrderRef,
      status,
      days,
      chargedXd,
      balanceAfter,
      JSON.stringify(redactSensitive(requestPayload || {})),
      JSON.stringify(redactSensitive(bwmResponse || {})),
      errorMessage,
    ]
  );
  return result.rows[0];
}

/**
 * Retrieve a single order by ID.
 * @param {string} id
 * @returns {Promise<Object|null>}
 */
async function findById(id) {
  const result = await query('SELECT * FROM orders WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function updateOrder(id, {
  botId = null,
  bwmOrderRef = null,
  status,
  chargedXd = null,
  balanceAfter = null,
  bwmResponse = null,
  errorMessage = null,
}) {
  const result = await query(
    `UPDATE orders
     SET bot_id = COALESCE($2, bot_id),
         bwm_order_ref = COALESCE($3, bwm_order_ref),
         status = COALESCE($4, status),
         charged_xd = COALESCE($5, charged_xd),
         balance_after = COALESCE($6, balance_after),
         bwm_response = COALESCE($7, bwm_response),
         error_message = COALESCE($8, error_message),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      botId,
      bwmOrderRef,
      status,
      chargedXd,
      balanceAfter,
      bwmResponse ? JSON.stringify(redactSensitive(bwmResponse)) : null,
      errorMessage,
    ]
  );
  return result.rows[0] || null;
}

async function findByUserId(userId, { limit = 50, offset = 0 } = {}) {
  const result = await query(
    'SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3',
    [userId, limit, offset]
  );
  return result.rows;
}

async function findAll({
  userId = null,
  status = null,
  packageId = null,
  providerKey = null,
  from = null,
  to = null,
  sort = 'desc',
  limit = 100,
  offset = 0,
} = {}) {
  const conditions = [];
  const values = [];

  if (userId) {
    values.push(userId);
    conditions.push(`user_id = $${values.length}`);
  }
  if (status) {
    values.push(status);
    conditions.push(`status = $${values.length}`);
  }
  if (packageId) {
    values.push(packageId);
    conditions.push(`package_id = $${values.length}`);
  }
  if (providerKey) {
    values.push(providerKey);
    conditions.push(`provider_key = $${values.length}`);
  }
  if (from) {
    values.push(from);
    conditions.push(`created_at >= $${values.length}`);
  }
  if (to) {
    values.push(to);
    conditions.push(`created_at <= $${values.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderDir = sort === 'asc' ? 'ASC' : 'DESC';
  const listValues = [...values, limit, offset];

  const result = await query(
    `SELECT * FROM orders ${whereClause} ORDER BY created_at ${orderDir} LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues
  );
  return result.rows;
}

module.exports = {
  createOrder,
  findById,
  updateOrder,
  findByUserId,
  findAll,
};

