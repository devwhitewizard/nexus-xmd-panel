const { BadRequestError } = require('../utils/errors');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertUuid(value, fieldName = 'id') {
  if (typeof value !== 'string' || !UUID_REGEX.test(value)) {
    throw new BadRequestError(`${fieldName} must be a valid UUID`, { field: fieldName }, 'VALIDATION_ERROR');
  }
  return value;
}

function validateCreateCustomBot(req, res, next) {
  const body = req.body || {};
  if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > 120) {
    return next(new BadRequestError('name must be between 2 and 120 characters', {}, 'VALIDATION_ERROR'));
  }
  if (body.sellingPrice !== undefined && (!Number.isFinite(Number(body.sellingPrice)) || Number(body.sellingPrice) < 0)) {
    return next(new BadRequestError('sellingPrice must be a non-negative number', {}, 'VALIDATION_ERROR'));
  }
  if (body.currency !== undefined && (typeof body.currency !== 'string' || body.currency.trim().length < 2 || body.currency.trim().length > 16)) {
    return next(new BadRequestError('currency must be a valid code (e.g., KES, USD)', {}, 'VALIDATION_ERROR'));
  }
  return next();
}

function validateUpdateCustomBot(req, res, next) {
  try {
    assertUuid(req.params.botId, 'botId');
    const body = req.body || {};
    if (body.sellingPrice !== undefined && (!Number.isFinite(Number(body.sellingPrice)) || Number(body.sellingPrice) < 0)) {
      throw new BadRequestError('sellingPrice must be a non-negative number', {}, 'VALIDATION_ERROR');
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

function validateUploadVersion(req, res, next) {
  try {
    assertUuid(req.params.botId, 'botId');
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length === 0) {
        throw new BadRequestError('Uploaded ZIP buffer is empty', {}, 'EMPTY_ARCHIVE');
      }
      return next();
    }
    if (req.body && typeof req.body.archiveBase64 === 'string' && req.body.archiveBase64.trim().length > 0) {
      return next();
    }
    throw new BadRequestError(
      'ZIP archive is required as application/zip binary body or JSON archiveBase64',
      {},
      'ARCHIVE_REQUIRED'
    );
  } catch (err) {
    return next(err);
  }
}

function validateDeployCustomBot(req, res, next) {
  try {
    assertUuid(req.params.botId, 'botId');
    if (req.body?.versionId) {
      assertUuid(req.body.versionId, 'versionId');
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

function validateExchangeRate(req, res, next) {
  const { fromCurrency, toCurrency, rate } = req.body || {};
  if (typeof fromCurrency !== 'string' || fromCurrency.trim().length < 2) {
    return next(new BadRequestError('fromCurrency is required', {}, 'VALIDATION_ERROR'));
  }
  if (typeof toCurrency !== 'string' || toCurrency.trim().length < 2) {
    return next(new BadRequestError('toCurrency is required', {}, 'VALIDATION_ERROR'));
  }
  if (!Number.isFinite(Number(rate)) || Number(rate) <= 0) {
    return next(new BadRequestError('rate must be a positive number', {}, 'VALIDATION_ERROR'));
  }
  return next();
}

function validateTemplateCatalogue(req, res, next) {
  const { upstreamTemplateId, name, sellingPrice } = req.body || {};
  if (typeof upstreamTemplateId !== 'string' || upstreamTemplateId.trim().length === 0) {
    return next(new BadRequestError('upstreamTemplateId is required', {}, 'VALIDATION_ERROR'));
  }
  if (typeof name !== 'string' || name.trim().length < 2) {
    return next(new BadRequestError('name is required', {}, 'VALIDATION_ERROR'));
  }
  if (!Number.isFinite(Number(sellingPrice)) || Number(sellingPrice) < 0) {
    return next(new BadRequestError('sellingPrice must be a non-negative number', {}, 'VALIDATION_ERROR'));
  }
  return next();
}

function validateBoostCatalogue(req, res, next) {
  const { upstreamServiceId, name, pricingMode } = req.body || {};
  if (typeof upstreamServiceId !== 'string' || upstreamServiceId.trim().length === 0) {
    return next(new BadRequestError('upstreamServiceId is required', {}, 'VALIDATION_ERROR'));
  }
  if (typeof name !== 'string' || name.trim().length < 2) {
    return next(new BadRequestError('name is required', {}, 'VALIDATION_ERROR'));
  }
  if (pricingMode && !['fixed', 'markup_percent'].includes(pricingMode)) {
    return next(new BadRequestError('pricingMode must be fixed or markup_percent', {}, 'VALIDATION_ERROR'));
  }
  return next();
}

module.exports = {
  assertUuid,
  validateCreateCustomBot,
  validateUpdateCustomBot,
  validateUploadVersion,
  validateDeployCustomBot,
  validateExchangeRate,
  validateTemplateCatalogue,
  validateBoostCatalogue,
};

