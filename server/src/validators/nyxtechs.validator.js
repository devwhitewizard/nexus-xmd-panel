const { BadRequestError } = require('../utils/errors');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateOrderIdParam(req, res, next) {
  if (!UUID_REGEX.test(String(req.params.orderId || ''))) {
    return next(new BadRequestError('Invalid orderId format', {}, 'INVALID_ID'));
  }
  return next();
}

function validateDeployTemplate(req, res, next) {
  const { botTemplateId, botName, sessionVar, months, idempotencyKey } = req.body || {};
  const errors = [];

  if (typeof botTemplateId !== 'string' || botTemplateId.trim().length === 0) {
    errors.push('botTemplateId is required');
  }
  if (typeof botName !== 'string' || botName.trim().length < 2 || botName.trim().length > 64) {
    errors.push('botName must be 2-64 characters');
  }
  if (typeof sessionVar !== 'string' || sessionVar.trim().length === 0) {
    errors.push('sessionVar is required');
  }
  if (!Number.isInteger(months) || months < 1 || months > 9) {
    errors.push('months must be an integer between 1 and 9');
  }
  if (idempotencyKey !== undefined && (typeof idempotencyKey !== 'string' || idempotencyKey.length > 120)) {
    errors.push('idempotencyKey must be a string up to 120 characters');
  }

  if (errors.length > 0) {
    return next(new BadRequestError('Validation failed', { errors }, 'VALIDATION_ERROR'));
  }

  req.validatedBody = {
    botTemplateId: botTemplateId.trim(),
    botName: botName.trim(),
    sessionVar: sessionVar.trim(),
    months,
    ...(idempotencyKey ? { idempotencyKey: idempotencyKey.trim() } : {}),
  };
  return next();
}

function validatePlaceBoostOrder(req, res, next) {
  const { serviceId, link, quantity, currency, idempotencyKey } = req.body || {};
  const errors = [];

  if (serviceId === undefined || serviceId === null || String(serviceId).trim().length === 0) {
    errors.push('serviceId is required');
  }
  if (typeof link !== 'string' || link.trim().length === 0) {
    errors.push('link is required');
  }
  if (!Number.isInteger(quantity) || quantity <= 0) {
    errors.push('quantity must be a positive integer');
  }
  if (currency !== undefined && (typeof currency !== 'string' || currency.trim().length < 2)) {
    errors.push('currency must be a valid currency code');
  }

  if (errors.length > 0) {
    return next(new BadRequestError('Validation failed', { errors }, 'VALIDATION_ERROR'));
  }

  req.validatedBody = {
    serviceId: String(serviceId).trim(),
    link: link.trim(),
    quantity,
    ...(currency ? { currency: currency.trim().toUpperCase() } : {}),
    ...(idempotencyKey ? { idempotencyKey: String(idempotencyKey).trim() } : {}),
  };
  return next();
}

module.exports = {
  validateOrderIdParam,
  validateDeployTemplate,
  validatePlaceBoostOrder,
};

