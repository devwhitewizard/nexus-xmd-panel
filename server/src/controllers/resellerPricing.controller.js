const resellerCatalogueService = require('../services/pricing/resellerCatalogue.service');
const { sendSuccess } = require('../utils/apiResponse');
const { assertUuid } = require('../validators/customBots.validator');

function getReqMeta(req) {
  return {
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
  };
}

// --- Customer Endpoints ---
async function listPublicTemplates(req, res, next) {
  try {
    const templates = await resellerCatalogueService.listTemplatesPublic();
    return sendSuccess(res, { data: { templates } });
  } catch (err) {
    return next(err);
  }
}

async function purchaseTemplate(req, res, next) {
  try {
    assertUuid(req.params.entryId, 'entryId');
    const result = await resellerCatalogueService.purchaseTemplateCatalogueEntry(
      req.user,
      req.params.entryId,
      req.body,
      getReqMeta(req)
    );
    return sendSuccess(res, { statusCode: 201, message: 'Template order processed', data: result });
  } catch (err) {
    return next(err);
  }
}

async function listPublicBoostServices(req, res, next) {
  try {
    const services = await resellerCatalogueService.listBoostPublic();
    return sendSuccess(res, { data: { services } });
  } catch (err) {
    return next(err);
  }
}

async function purchaseBoostService(req, res, next) {
  try {
    assertUuid(req.params.entryId, 'entryId');
    const result = await resellerCatalogueService.purchaseBoostCatalogueEntry(
      req.user,
      req.params.entryId,
      req.body,
      getReqMeta(req)
    );
    return sendSuccess(res, { statusCode: 201, message: 'Boost order processed', data: result });
  } catch (err) {
    return next(err);
  }
}

// --- Admin Endpoints ---
async function listExchangeRatesAdmin(req, res, next) {
  try {
    const rates = await resellerCatalogueService.listExchangeRates();
    return sendSuccess(res, { data: { rates } });
  } catch (err) {
    return next(err);
  }
}

async function setExchangeRateAdmin(req, res, next) {
  try {
    const rate = await resellerCatalogueService.setExchangeRate(req.user, req.body, getReqMeta(req));
    return sendSuccess(res, { message: 'Exchange rate saved', data: { rate } });
  } catch (err) {
    return next(err);
  }
}

async function listTemplatesAdmin(req, res, next) {
  try {
    const templates = await resellerCatalogueService.listTemplatesAdmin();
    return sendSuccess(res, { data: { templates } });
  } catch (err) {
    return next(err);
  }
}

async function createTemplateAdmin(req, res, next) {
  try {
    const template = await resellerCatalogueService.createTemplateCatalogueEntry(req.user, req.body, getReqMeta(req));
    return sendSuccess(res, { statusCode: 201, message: 'Template catalogue entry created', data: { template } });
  } catch (err) {
    return next(err);
  }
}

async function updateTemplateAdmin(req, res, next) {
  try {
    assertUuid(req.params.entryId, 'entryId');
    const template = await resellerCatalogueService.updateTemplateCatalogueEntry(
      req.user,
      req.params.entryId,
      req.body,
      getReqMeta(req)
    );
    return sendSuccess(res, { message: 'Template catalogue entry updated', data: { template } });
  } catch (err) {
    return next(err);
  }
}

async function listBoostAdmin(req, res, next) {
  try {
    const services = await resellerCatalogueService.listBoostAdmin();
    return sendSuccess(res, { data: { services } });
  } catch (err) {
    return next(err);
  }
}

async function createBoostAdmin(req, res, next) {
  try {
    const service = await resellerCatalogueService.createBoostCatalogueEntry(req.user, req.body, getReqMeta(req));
    return sendSuccess(res, { statusCode: 201, message: 'Boost catalogue entry created', data: { service } });
  } catch (err) {
    return next(err);
  }
}

async function updateBoostAdmin(req, res, next) {
  try {
    assertUuid(req.params.entryId, 'entryId');
    const service = await resellerCatalogueService.updateBoostCatalogueEntry(
      req.user,
      req.params.entryId,
      req.body,
      getReqMeta(req)
    );
    return sendSuccess(res, { message: 'Boost catalogue entry updated', data: { service } });
  } catch (err) {
    return next(err);
  }
}

async function getRevenueReportAdmin(req, res, next) {
  try {
    const report = await resellerCatalogueService.getRevenueAndCostReport({
      from: req.query.from || null,
      to: req.query.to || null,
    });
    return sendSuccess(res, { data: { report } });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listPublicTemplates,
  purchaseTemplate,
  listPublicBoostServices,
  purchaseBoostService,
  listExchangeRatesAdmin,
  setExchangeRateAdmin,
  listTemplatesAdmin,
  createTemplateAdmin,
  updateTemplateAdmin,
  listBoostAdmin,
  createBoostAdmin,
  updateBoostAdmin,
  getRevenueReportAdmin,
};

