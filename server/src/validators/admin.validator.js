const { BadRequestError } = require('../utils/errors');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateUuidParam(paramName = 'id') {
  return (req, res, next) => {
    if (!UUID_REGEX.test(String(req.params[paramName] || ''))) {
      return next(new BadRequestError(`Invalid ${paramName} format`, {}, 'INVALID_ID'));
    }
    return next();
  };
}

function validateCustomerStatusUpdate(req, res, next) {
  const { action, is_active, reason } = req.body || {};
  const errors = [];

  const validActions = new Set(['activate', 'suspend', 'reactivate']);
  if (action !== undefined && !validActions.has(action)) {
    errors.push('action must be one of: activate, suspend, reactivate');
  }
  if (is_active !== undefined && typeof is_active !== 'boolean') {
    errors.push('is_active must be a boolean');
  }
  if (action === undefined && is_active === undefined) {
    errors.push('Either action or is_active is required');
  }
  if (reason !== undefined && reason !== null && typeof reason !== 'string') {
    errors.push('reason must be a string');
  }

  if (errors.length > 0) {
    return next(new BadRequestError('Validation failed', { errors }, 'VALIDATION_ERROR'));
  }

  req.validatedBody = {
    ...(action !== undefined ? { action } : {}),
    ...(is_active !== undefined ? { is_active } : {}),
    ...(reason ? { reason: reason.trim() } : {}),
  };
  return next();
}

module.exports = {
  validateUuidParam,
  validateCustomerStatusUpdate,
};

