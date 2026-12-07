const nyxtechsClient = require('../services/nyxtechs/nyxtechs.client');
const nyxtechsBotsService = require('../services/nyxtechs/nyxtechs.bots.service');
const nyxtechsBoostService = require('../services/nyxtechs/nyxtechs.boost.service');
const { sendSuccess } = require('../utils/apiResponse');

function getReqMeta(req) {
  return {
    ip: req.ip,
    userAgent: req.get('user-agent') || null,
  };
}

async function getAdminStatus(req, res, next) {
  try {
    return sendSuccess(res, {
      message: 'NyxTechs provider status retrieved successfully',
      data: nyxtechsClient.getProviderStatus(),
    });
  } catch (err) {
    return next(err);
  }
}

async function getAdminMe(req, res, next) {
  try {
    const data = await nyxtechsClient.getMe();
    return sendSuccess(res, {
      message: 'NyxTechs account details retrieved successfully',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

async function getBotTemplates(req, res, next) {
  try {
    const templates = await nyxtechsBotsService.getTemplates();
    return sendSuccess(res, {
      message: 'NyxTechs bot templates retrieved successfully',
      data: { templates },
    });
  } catch (err) {
    return next(err);
  }
}

async function deployTemplate(req, res, next) {
  try {
    const data = await nyxtechsBotsService.deployTemplate(
      req.user,
      req.validatedBody,
      getReqMeta(req)
    );
    return sendSuccess(res, {
      statusCode: data.idempotent_replay ? 200 : 201,
      message: 'NyxTechs bot template deployed successfully',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

async function listAccountBots(req, res, next) {
  try {
    const bots = await nyxtechsBotsService.listAccountBots();
    return sendSuccess(res, {
      message: 'NyxTechs account bots retrieved successfully',
      data: { bots },
    });
  } catch (err) {
    return next(err);
  }
}

async function stopBot(req, res, next) {
  try {
    const data = await nyxtechsBotsService.stopBot(req.user, req.params.id, getReqMeta(req));
    return sendSuccess(res, { message: 'NyxTechs bot stopped successfully', data });
  } catch (err) {
    return next(err);
  }
}

async function restartBot(req, res, next) {
  try {
    const data = await nyxtechsBotsService.restartBot(req.user, req.params.id, getReqMeta(req));
    return sendSuccess(res, { message: 'NyxTechs bot restarted successfully', data });
  } catch (err) {
    return next(err);
  }
}

async function deleteBot(req, res, next) {
  try {
    const confirmed = req.body?.confirmed === true || req.query?.confirmed === 'true';
    const data = await nyxtechsBotsService.deleteBot(
      req.user,
      req.params.id,
      { confirmed },
      getReqMeta(req)
    );
    return sendSuccess(res, { message: 'NyxTechs bot deleted successfully', data });
  } catch (err) {
    return next(err);
  }
}

async function getBoostServices(req, res, next) {
  try {
    const { search, category, currency } = req.query;
    const data = await nyxtechsBoostService.getServices({ search, category, currency });
    return sendSuccess(res, {
      message: 'NyxTechs boost services retrieved successfully',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

async function getBoostCategories(req, res, next) {
  try {
    const data = await nyxtechsBoostService.getCategories();
    return sendSuccess(res, {
      message: 'NyxTechs boost categories retrieved successfully',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

async function placeBoostOrder(req, res, next) {
  try {
    const data = await nyxtechsBoostService.placeOrder(
      req.user,
      req.validatedBody,
      getReqMeta(req)
    );
    return sendSuccess(res, {
      statusCode: data.idempotent_replay ? 200 : 201,
      message: 'NyxTechs boost order placed successfully',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

async function listBoostOrders(req, res, next) {
  try {
    const data = await nyxtechsBoostService.listOrders(req.query);
    return sendSuccess(res, {
      message: 'NyxTechs boost orders retrieved successfully',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

async function refreshBoostOrder(req, res, next) {
  try {
    const data = await nyxtechsBoostService.refreshOrderStatus(req.params.id);
    return sendSuccess(res, {
      message: 'NyxTechs boost order status refreshed',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

async function reconcileOrder(req, res, next) {
  try {
    const data = await nyxtechsBotsService.reconcileOrder(
      req.user,
      req.params.orderId,
      getReqMeta(req)
    );
    return sendSuccess(res, {
      message: 'NyxTechs order reconciliation reviewed',
      data,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAdminStatus,
  getAdminMe,
  getBotTemplates,
  deployTemplate,
  listAccountBots,
  stopBot,
  restartBot,
  deleteBot,
  getBoostServices,
  getBoostCategories,
  placeBoostOrder,
  listBoostOrders,
  refreshBoostOrder,
  reconcileOrder,
};

