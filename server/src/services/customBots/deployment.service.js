const { withTransaction } = require('../../config/db');
const customBotModel = require('../../models/customBot.model');
const versionModel = require('../../models/customBotVersion.model');
const deploymentModel = require('../../models/customBotDeployment.model');
const orderModel = require('../../models/order.model');
const auditLogModel = require('../../models/auditLog.model');
const { getRuntimeAdapter } = require('./runtimeAdapter');
const billingService = require('../pricing/resellerBilling.service');
const {
  AppError,
  ConflictError,
  NotFoundError,
} = require('../../utils/errors');

async function deployCustomBot(user, { botId, versionId = null, idempotencyKey = null }, reqMeta = {}) {
  const runtime = getRuntimeAdapter();
  if (!runtime.isAvailable()) {
    throw new AppError(
      'Custom bot deployment is currently unavailable because no isolated runtime is configured',
      503,
      'CUSTOM_BOT_RUNTIME_UNAVAILABLE',
      runtime.getHealth()
    );
  }

  const bot = await customBotModel.findPublishedByIdPublic(botId);
  if (!bot) {
    throw new NotFoundError('Published custom bot not found or unavailable', {}, 'CUSTOM_BOT_NOT_FOUND');
  }

  const targetVersionId = versionId || bot.current_version_id;
  const version = await versionModel.findById(targetVersionId);
  if (!version || version.bot_id !== bot.id || version.status !== 'published') {
    throw new NotFoundError('Published bot version not found', {}, 'VERSION_NOT_FOUND');
  }

  const sellingPrice = version.selling_price_override !== null && version.selling_price_override !== undefined
    ? Number(version.selling_price_override)
    : Number(bot.selling_price);
  const currency = version.currency_override || bot.currency;

  const pricingSnapshot = billingService.buildPricingSnapshot({
    customerSellingPrice: sellingPrice,
    customerCurrency: currency,
    internalPlatformCost: Number(bot.internal_cost_estimate || 0),
    pricingSource: version.selling_price_override !== null ? 'version_override' : 'bot_catalogue',
    metadata: {
      botId: bot.id,
      versionId: version.id,
      versionNumber: version.version_number,
    },
  });

  const key = idempotencyKey || `custombot:${user.id}:${bot.id}:${version.id}:${Date.now()}`;

  const charge = await billingService.chargeCustomerWalletAtomically({
    userId: user.id,
    amount: sellingPrice,
    currency,
    idempotencyKey: key,
    serviceType: 'custom_bot_deploy',
    providerKey: runtime.key,
    requestPayload: { botId: bot.id, versionId: version.id },
    pricingSnapshot,
    description: `Custom bot deployment: ${bot.name} v${version.version_label}`,
  });

  if (!charge.created) {
    if (charge.order.status === 'completed') {
      return { idempotent_replay: true, order: charge.order };
    }
    throw new ConflictError(
      `Custom bot deployment order is already ${charge.order.status}`,
      { orderId: charge.order.id, status: charge.order.status },
      'DUPLICATE_DEPLOYMENT_ORDER'
    );
  }

  const deployment = await withTransaction(async (client) => {
    const res = await client.query(
      `INSERT INTO custom_bot_deployments (
         user_id, order_id, bot_id, version_id, runtime_key,
         idempotency_key, status, pricing_snapshot
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'processing', $7)
       RETURNING *`,
      [
        user.id,
        charge.order.id,
        bot.id,
        version.id,
        runtime.key,
        key,
        JSON.stringify(pricingSnapshot),
      ]
    );
    return res.rows[0];
  });

  try {
    const runtimeResult = await runtime.deploy({
      deploymentId: deployment.id,
      userId: user.id,
      bot,
      version,
      limits: {
        cpuMillicores: bot.min_cpu_millicores,
        memoryMb: bot.min_memory_mb,
        storageMb: bot.min_storage_mb,
      },
    });

    await orderModel.updateOrder(charge.order.id, {
      status: 'completed',
      bwmOrderRef: runtimeResult?.externalRuntimeId || null,
      bwmResponse: runtimeResult || {},
    });

    const updatedDeployment = await deploymentModel.updateStatus(deployment.id, {
      status: 'successful',
      externalRuntimeId: runtimeResult?.externalRuntimeId || null,
      runtimeMetadata: runtimeResult || {},
    });

    await auditLogModel.createAuditLog({
      userId: user.id,
      action: 'CUSTOM_BOT_DEPLOYED',
      resourceType: 'custom_bot_deployment',
      resourceId: deployment.id,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      details: { botId: bot.id, versionId: version.id, orderId: charge.order.id },
    });

    return { order: await orderModel.findById(charge.order.id), deployment: updatedDeployment };
  } catch (err) {
    if (err.isUncertain) {
      await orderModel.updateOrder(charge.order.id, {
        status: 'uncertain',
        errorMessage: err.message,
      });
      await deploymentModel.updateStatus(deployment.id, {
        status: 'uncertain',
        errorCode: err.code || 'UNCERTAIN_OUTCOME',
        errorMessage: err.message,
      });
      throw err;
    }

    await orderModel.updateOrder(charge.order.id, {
      status: 'failed',
      errorMessage: err.message,
    });
    await deploymentModel.updateStatus(deployment.id, {
      status: 'failed',
      errorCode: err.code || 'DEPLOYMENT_FAILED',
      errorMessage: err.message,
    });
    await billingService.refundCustomerOrderAtomically({
      orderId: charge.order.id,
      reason: `Custom bot deployment failed: ${err.message}`,
    });
    throw err;
  }
}

async function listCustomerDeployments(userId, pagination = {}) {
  return deploymentModel.findByUserId(userId, pagination);
}

async function getCustomerDeployment(userId, deploymentId) {
  const deployment = await deploymentModel.findByIdAndUserId(deploymentId, userId);
  if (!deployment) {
    throw new NotFoundError('Deployment not found', {}, 'DEPLOYMENT_NOT_FOUND');
  }
  return deployment;
}

async function performCustomerDeploymentAction(userId, deploymentId, action, reqMeta = {}) {
  const deployment = await getCustomerDeployment(userId, deploymentId);
  const runtime = getRuntimeAdapter();
  runtime.assertSupported(action);

  const result = await runtime[action]({
    deploymentId: deployment.id,
    externalRuntimeId: deployment.external_runtime_id,
  });

  if (action === 'stop') {
    await deploymentModel.updateStatus(deployment.id, { status: 'stopped' });
  } else if (action === 'restart') {
    await deploymentModel.updateStatus(deployment.id, { status: 'successful' });
  }

  await auditLogModel.createAuditLog({
    userId,
    action: `CUSTOM_BOT_DEPLOYMENT_${action.toUpperCase()}`,
    resourceType: 'custom_bot_deployment',
    resourceId: deployment.id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
  });

  return result;
}

async function listDeploymentsAdmin(filters = {}) {
  return deploymentModel.findAllAdmin(filters);
}

async function getDeploymentAdmin(deploymentId) {
  const deployment = await deploymentModel.findById(deploymentId);
  if (!deployment) {
    throw new NotFoundError('Deployment not found', {}, 'DEPLOYMENT_NOT_FOUND');
  }
  return deployment;
}

async function reconcileDeploymentAdmin(adminUser, deploymentId, reqMeta = {}) {
  const deployment = await getDeploymentAdmin(deploymentId);
  const runtime = getRuntimeAdapter();
  runtime.assertSupported('reconcile');

  const statusResult = await runtime.getStatus({
    deploymentId: deployment.id,
    externalRuntimeId: deployment.external_runtime_id,
  });

  const mappedStatus = statusResult?.running ? 'successful' : statusResult?.status || deployment.status;
  const updated = await deploymentModel.updateStatus(deployment.id, {
    status: mappedStatus,
    runtimeMetadata: statusResult || {},
  });

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'CUSTOM_BOT_DEPLOYMENT_RECONCILED',
    resourceType: 'custom_bot_deployment',
    resourceId: deployment.id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    details: { mappedStatus },
  });

  return updated;
}

module.exports = {
  deployCustomBot,
  listCustomerDeployments,
  getCustomerDeployment,
  performCustomerDeploymentAction,
  listDeploymentsAdmin,
  getDeploymentAdmin,
  reconcileDeploymentAdmin,
};

