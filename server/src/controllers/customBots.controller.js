const catalogueService = require('../services/customBots/catalogue.service');
const deploymentService = require('../services/customBots/deployment.service');
const { getRuntimeAdapter } = require('../services/customBots/runtimeAdapter');
const { sendSuccess } = require('../utils/apiResponse');
const { assertUuid } = require('../validators/customBots.validator');

function getReqMeta(req) {
  return {
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
  };
}

// --- Customer Endpoints ---
async function listPublicBots(req, res, next) {
  try {
    const bots = await catalogueService.listPublicBots({
      category: req.query.category || null,
      limit: Math.min(Number(req.query.limit) || 50, 100),
      offset: Number(req.query.offset) || 0,
    });
    return sendSuccess(res, { data: { bots } });
  } catch (err) {
    return next(err);
  }
}

async function getPublicBot(req, res, next) {
  try {
    assertUuid(req.params.botId, 'botId');
    const bot = await catalogueService.getPublicBot(req.params.botId);
    return sendSuccess(res, { data: { bot } });
  } catch (err) {
    return next(err);
  }
}

async function deployCustomBot(req, res, next) {
  try {
    const result = await deploymentService.deployCustomBot(
      req.user,
      {
        botId: req.params.botId,
        versionId: req.body?.versionId || null,
        idempotencyKey: req.body?.idempotencyKey || null,
      },
      getReqMeta(req)
    );
    return sendSuccess(res, {
      statusCode: 201,
      message: 'Custom bot deployment created',
      data: result,
    });
  } catch (err) {
    return next(err);
  }
}

async function listMyDeployments(req, res, next) {
  try {
    const deployments = await deploymentService.listCustomerDeployments(req.user.id, {
      limit: Math.min(Number(req.query.limit) || 50, 100),
      offset: Number(req.query.offset) || 0,
    });
    return sendSuccess(res, { data: { deployments } });
  } catch (err) {
    return next(err);
  }
}

async function getMyDeployment(req, res, next) {
  try {
    assertUuid(req.params.deploymentId, 'deploymentId');
    const deployment = await deploymentService.getCustomerDeployment(req.user.id, req.params.deploymentId);
    return sendSuccess(res, { data: { deployment } });
  } catch (err) {
    return next(err);
  }
}

async function stopMyDeployment(req, res, next) {
  try {
    assertUuid(req.params.deploymentId, 'deploymentId');
    const result = await deploymentService.performCustomerDeploymentAction(
      req.user.id,
      req.params.deploymentId,
      'stop',
      getReqMeta(req)
    );
    return sendSuccess(res, { message: 'Deployment stopped', data: result });
  } catch (err) {
    return next(err);
  }
}

async function restartMyDeployment(req, res, next) {
  try {
    assertUuid(req.params.deploymentId, 'deploymentId');
    const result = await deploymentService.performCustomerDeploymentAction(
      req.user.id,
      req.params.deploymentId,
      'restart',
      getReqMeta(req)
    );
    return sendSuccess(res, { message: 'Deployment restarted', data: result });
  } catch (err) {
    return next(err);
  }
}

// --- Admin Endpoints ---
async function createBotAdmin(req, res, next) {
  try {
    const bot = await catalogueService.createBot(req.user, req.body, getReqMeta(req));
    return sendSuccess(res, { statusCode: 201, message: 'Custom bot created', data: { bot } });
  } catch (err) {
    return next(err);
  }
}

async function listBotsAdmin(req, res, next) {
  try {
    const bots = await catalogueService.listBotsAdmin({
      status: req.query.status || null,
      category: req.query.category || null,
      limit: Math.min(Number(req.query.limit) || 100, 200),
      offset: Number(req.query.offset) || 0,
    });
    return sendSuccess(res, { data: { bots } });
  } catch (err) {
    return next(err);
  }
}

async function getBotAdmin(req, res, next) {
  try {
    assertUuid(req.params.botId, 'botId');
    const details = await catalogueService.getBotAdmin(req.params.botId);
    return sendSuccess(res, { data: details });
  } catch (err) {
    return next(err);
  }
}

async function updateBotAdmin(req, res, next) {
  try {
    const bot = await catalogueService.updateBot(req.user, req.params.botId, req.body, getReqMeta(req));
    return sendSuccess(res, { message: 'Custom bot updated', data: { bot } });
  } catch (err) {
    return next(err);
  }
}

async function uploadVersionAdmin(req, res, next) {
  try {
    const isRaw = Buffer.isBuffer(req.body);
    const archiveBuffer = isRaw
      ? req.body
      : Buffer.from(req.body.archiveBase64, 'base64');

    const version = await catalogueService.uploadBotSourceVersion(
      req.user,
      req.params.botId,
      {
        archiveBuffer,
        originalFilename: isRaw ? req.get('x-filename') || 'source.zip' : req.body.originalFilename || 'source.zip',
        versionLabel: isRaw ? req.get('x-version-label') || null : req.body.versionLabel || null,
        runtimeType: isRaw ? req.get('x-runtime-type') || null : req.body.runtimeType || null,
        runtimeVersion: isRaw ? req.get('x-runtime-version') || null : req.body.runtimeVersion || null,
        entryPoint: isRaw ? req.get('x-entry-point') || null : req.body.entryPoint || null,
        sellingPriceOverride: !isRaw && req.body.sellingPriceOverride !== undefined ? req.body.sellingPriceOverride : null,
        currencyOverride: !isRaw ? req.body.currencyOverride || null : null,
      },
      getReqMeta(req)
    );
    return sendSuccess(res, { statusCode: 201, message: 'Source version uploaded and validated', data: { version } });
  } catch (err) {
    return next(err);
  }
}

async function getVersionStatusAdmin(req, res, next) {
  try {
    assertUuid(req.params.botId, 'botId');
    assertUuid(req.params.versionId, 'versionId');
    const version = await catalogueService.getVersionStatusAdmin(req.params.botId, req.params.versionId);
    return sendSuccess(res, { data: { version } });
  } catch (err) {
    return next(err);
  }
}

async function publishBotAdmin(req, res, next) {
  try {
    assertUuid(req.params.botId, 'botId');
    if (req.body?.versionId) assertUuid(req.body.versionId, 'versionId');
    const bot = await catalogueService.publishBot(
      req.user,
      req.params.botId,
      { versionId: req.body?.versionId || null },
      getReqMeta(req)
    );
    return sendSuccess(res, { message: 'Custom bot published', data: { bot } });
  } catch (err) {
    return next(err);
  }
}

async function unpublishBotAdmin(req, res, next) {
  try {
    assertUuid(req.params.botId, 'botId');
    const bot = await catalogueService.unpublishBot(req.user, req.params.botId, getReqMeta(req));
    return sendSuccess(res, { message: 'Custom bot unpublished', data: { bot } });
  } catch (err) {
    return next(err);
  }
}

async function setAvailabilityAdmin(req, res, next) {
  try {
    assertUuid(req.params.botId, 'botId');
    const bot = await catalogueService.setBotAvailability(
      req.user,
      req.params.botId,
      req.body?.isAvailable !== false,
      getReqMeta(req)
    );
    return sendSuccess(res, { message: 'Custom bot availability updated', data: { bot } });
  } catch (err) {
    return next(err);
  }
}

async function archiveBotAdmin(req, res, next) {
  try {
    assertUuid(req.params.botId, 'botId');
    const bot = await catalogueService.archiveBot(req.user, req.params.botId, getReqMeta(req));
    return sendSuccess(res, { message: 'Custom bot archived', data: { bot } });
  } catch (err) {
    return next(err);
  }
}

async function getRuntimeHealthAdmin(req, res) {
  const runtime = getRuntimeAdapter();
  return sendSuccess(res, { data: { runtime: runtime.getHealth() } });
}

async function listDeploymentsAdmin(req, res, next) {
  try {
    const deployments = await deploymentService.listDeploymentsAdmin({
      status: req.query.status || null,
      userId: req.query.userId || null,
      limit: Math.min(Number(req.query.limit) || 100, 200),
      offset: Number(req.query.offset) || 0,
    });
    return sendSuccess(res, { data: { deployments } });
  } catch (err) {
    return next(err);
  }
}

async function getDeploymentAdmin(req, res, next) {
  try {
    assertUuid(req.params.deploymentId, 'deploymentId');
    const deployment = await deploymentService.getDeploymentAdmin(req.params.deploymentId);
    return sendSuccess(res, { data: { deployment } });
  } catch (err) {
    return next(err);
  }
}

async function reconcileDeploymentAdmin(req, res, next) {
  try {
    assertUuid(req.params.deploymentId, 'deploymentId');
    const deployment = await deploymentService.reconcileDeploymentAdmin(
      req.user,
      req.params.deploymentId,
      getReqMeta(req)
    );
    return sendSuccess(res, { message: 'Deployment reconciled', data: { deployment } });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listPublicBots,
  getPublicBot,
  deployCustomBot,
  listMyDeployments,
  getMyDeployment,
  stopMyDeployment,
  restartMyDeployment,
  createBotAdmin,
  listBotsAdmin,
  getBotAdmin,
  updateBotAdmin,
  uploadVersionAdmin,
  getVersionStatusAdmin,
  publishBotAdmin,
  unpublishBotAdmin,
  setAvailabilityAdmin,
  archiveBotAdmin,
  getRuntimeHealthAdmin,
  listDeploymentsAdmin,
  getDeploymentAdmin,
  reconcileDeploymentAdmin,
};

