const { withTransaction } = require('../../config/db');
const nyxtechsClient = require('./nyxtechs.client');
const orderModel = require('../../models/order.model');
const auditLogModel = require('../../models/auditLog.model');
const {
  BadRequestError,
  ConflictError,
  NotFoundError,
} = require('../../utils/errors');

function unwrapData(res) {
  if (res && typeof res === 'object' && res.data !== undefined) {
    return res.data;
  }
  return res;
}

function assertValidBotId(id) {
  if (typeof id !== 'string' || id.trim().length === 0 || id.trim().length > 128) {
    throw new BadRequestError('Valid NyxTechs bot ID is required', {}, 'INVALID_BOT_ID');
  }
  return id.trim();
}

/**
 * Retrieve available bot templates from NyxTechs.
 */
async function getTemplates() {
  const res = await nyxtechsClient.getBotTemplates();
  return unwrapData(res);
}

/**
 * List bots belonging to the configured NyxTechs reseller account.
 */
async function listAccountBots() {
  const res = await nyxtechsClient.listBots();
  return unwrapData(res);
}

/**
 * Acquire a database-backed idempotency lock in `orders` for a NyxTechs paid operation.
 * Prevents duplicate upstream submissions across concurrent requests.
 */
async function acquireNyxTechsOrderLock({
  userId,
  serviceType,
  idempotencyKey,
  requestPayload,
}) {
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM orders
       WHERE user_id = $1
         AND provider_key = 'nyxtechs'
         AND service_type = $2
         AND request_payload->>'idempotency_key' = $3
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [userId, serviceType, idempotencyKey]
    );

    const existing = existingRes.rows[0] || null;
    if (existing && ['pending', 'completed', 'uncertain'].includes(existing.status)) {
      return { created: false, order: existing };
    }

    const insertRes = await client.query(
      `INSERT INTO orders (
         user_id, provider_key, service_type, status, request_payload
       )
       VALUES ($1, 'nyxtechs', $2, 'pending', $3)
       RETURNING *`,
      [
        userId,
        serviceType,
        JSON.stringify({ ...requestPayload, idempotency_key: idempotencyKey }),
      ]
    );

    return { created: true, order: insertRes.rows[0] };
  });
}

/**
 * Deploy a NyxTechs bot template with strict validation, DB idempotency,
 * and zero logging/persistence of raw `sessionVar`.
 */
async function deployTemplate(
  user,
  { botTemplateId, botName, sessionVar, months, idempotencyKey },
  reqMeta = {}
) {
  if (!Number.isInteger(months) || months < 1 || months > 9) {
    throw new BadRequestError('months must be an integer between 1 and 9', {}, 'INVALID_MONTHS');
  }
  if (typeof sessionVar !== 'string' || sessionVar.trim().length === 0) {
    throw new BadRequestError('sessionVar is required', {}, 'INVALID_SESSION_VAR');
  }

  const key = idempotencyKey || `nyxbot:${user.id}:${botTemplateId}:${botName}:${months}`;
  const { created, order } = await acquireNyxTechsOrderLock({
    userId: user.id,
    serviceType: 'nyxtechs_bot_deploy',
    idempotencyKey: key,
    requestPayload: {
      botTemplateId,
      botName,
      months,
      // Explicitly omit sessionVar from DB persistence
    },
  });

  if (!created) {
    if (order.status === 'completed') {
      return { idempotent_replay: true, order, result: order.bwm_response };
    }
    throw new ConflictError(
      `NyxTechs bot deployment is already ${order.status} for this idempotency key`,
      { order_id: order.id, status: order.status },
      order.status === 'uncertain' ? 'OPERATION_UNCERTAIN' : 'DUPLICATE_OPERATION'
    );
  }

  try {
    const raw = await nyxtechsClient.deployBotTemplate({
      botTemplateId,
      botName,
      sessionVar,
      months,
    });
    const data = unwrapData(raw);
    const externalId = data?.id ?? data?.bot?.id ?? data?.botId ?? null;

    const updatedOrder = await orderModel.updateOrder(order.id, {
      bwmOrderRef: externalId ? String(externalId) : null,
      status: 'completed',
      bwmResponse: data,
    });

    await auditLogModel.createAuditLog({
      userId: user.id,
      action: 'NYXTECHS_BOT_DEPLOYED',
      resourceType: 'order',
      resourceId: order.id,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      status: 'success',
      details: { provider: 'nyxtechs', botTemplateId, botName, months, externalId },
    });

    return { idempotent_replay: false, order: updatedOrder, result: data };
  } catch (err) {
    const nextStatus = err.isUncertain ? 'uncertain' : 'failed';
    await orderModel.updateOrder(order.id, {
      status: nextStatus,
      errorMessage: err.message,
      bwmResponse: err.details || {},
    });

    await auditLogModel.createAuditLog({
      userId: user.id,
      action: err.isUncertain ? 'NYXTECHS_BOT_DEPLOY_UNCERTAIN' : 'NYXTECHS_BOT_DEPLOY_FAILED',
      resourceType: 'order',
      resourceId: order.id,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      status: nextStatus,
      details: { provider: 'nyxtechs', code: err.code },
    });

    throw err;
  }
}

async function stopBot(actorUser, id, reqMeta = {}) {
  const botId = assertValidBotId(id);
  const res = await nyxtechsClient.stopBot(botId);
  await auditLogModel.createAuditLog({
    userId: actorUser.id,
    action: 'NYXTECHS_BOT_STOPPED',
    resourceType: 'nyxtechs_bot',
    resourceId: botId,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    status: 'success',
  });
  return unwrapData(res);
}

async function restartBot(actorUser, id, reqMeta = {}) {
  const botId = assertValidBotId(id);
  const res = await nyxtechsClient.restartBot(botId);
  await auditLogModel.createAuditLog({
    userId: actorUser.id,
    action: 'NYXTECHS_BOT_RESTARTED',
    resourceType: 'nyxtechs_bot',
    resourceId: botId,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    status: 'success',
  });
  return unwrapData(res);
}

async function deleteBot(actorUser, id, { confirmed = false } = {}, reqMeta = {}) {
  if (confirmed !== true) {
    throw new BadRequestError(
      'Explicit confirmation (confirmed: true) is required to delete a NyxTechs bot',
      {},
      'CONFIRMATION_REQUIRED'
    );
  }
  const botId = assertValidBotId(id);
  const res = await nyxtechsClient.deleteBot(botId);
  await auditLogModel.createAuditLog({
    userId: actorUser.id,
    action: 'NYXTECHS_BOT_DELETED',
    resourceType: 'nyxtechs_bot',
    resourceId: botId,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    status: 'success',
  });
  return unwrapData(res);
}

/**
 * Reconcile an uncertain NyxTechs order without assuming name/link alone proves identity.
 */
async function reconcileOrder(adminUser, orderId, reqMeta = {}) {
  const order = await orderModel.findById(orderId);
  if (!order || order.provider_key !== 'nyxtechs') {
    throw new NotFoundError('NyxTechs order not found', {}, 'ORDER_NOT_FOUND');
  }

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'NYXTECHS_ORDER_RECONCILIATION_REVIEWED',
    resourceType: 'order',
    resourceId: order.id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    status: order.status,
    details: { service_type: order.service_type },
  });

  if (order.status === 'completed') {
    return { outcome: 'already_completed', order };
  }

  // Name/link matching alone cannot prove upstream identity; require admin verification
  return {
    outcome: 'manual_review_required',
    order,
    note: 'NyxTechs does not expose an upstream idempotency key; verify upstream account logs before authorizing a new attempt.',
  };
}

module.exports = {
  getTemplates,
  listAccountBots,
  acquireNyxTechsOrderLock,
  deployTemplate,
  stopBot,
  restartBot,
  deleteBot,
  reconcileOrder,
};

