const express = require('express');
const rateLimit = require('express-rate-limit');
const nyxtechsController = require('../controllers/nyxtechs.controller');
const nyxtechsClient = require('../services/nyxtechs/nyxtechs.client');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/role.middleware');
const { AppError } = require('../utils/errors');
const {
  validateOrderIdParam,
  validateDeployTemplate,
  validatePlaceBoostOrder,
} = require('../validators/nyxtechs.validator');
const { env } = require('../config/env');

const router = express.Router();

const catalogueLimiter = rateLimit({
  windowMs: env.rateLimit.windowMs,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many catalogue requests, please slow down',
    error: { code: 'RATE_LIMIT_EXCEEDED', details: {} },
  },
});

function requireCustomerPurchasesEnabled(req, res, next) {
  const status = nyxtechsClient.getProviderStatus();
  if (!status.customer_purchases_enabled) {
    return next(
      new AppError(
        'Customer paid NyxTechs operations are disabled until customer pricing, markup, and TX conversion policy are approved',
        503,
        'NYXTECHS_BILLING_POLICY_REQUIRED'
      )
    );
  }
  return next();
}

router.use(authenticate);

// Authenticated read-only catalogues (rate-limited, 12-minute cached for boost)
router.get('/bot-templates', catalogueLimiter, nyxtechsController.getBotTemplates);
router.get('/boost/services', catalogueLimiter, nyxtechsController.getBoostServices);
router.get('/boost/categories', catalogueLimiter, nyxtechsController.getBoostCategories);

// Customer paid operations (gated until billing & markup policy is approved)
router.post(
  '/bots/deploy-template',
  requireCustomerPurchasesEnabled,
  validateDeployTemplate,
  nyxtechsController.deployTemplate
);
router.post(
  '/boost/order',
  requireCustomerPurchasesEnabled,
  validatePlaceBoostOrder,
  nyxtechsController.placeBoostOrder
);

// Admin-only diagnostics, account inspection, bot controls, boost order review, and reconciliation
router.get('/admin/status', requireRole('admin'), nyxtechsController.getAdminStatus);
router.get('/admin/me', requireRole('admin'), nyxtechsController.getAdminMe);
router.get('/admin/bots', requireRole('admin'), nyxtechsController.listAccountBots);
router.post('/admin/bots/:id/stop', requireRole('admin'), nyxtechsController.stopBot);
router.post('/admin/bots/:id/restart', requireRole('admin'), nyxtechsController.restartBot);
router.delete('/admin/bots/:id', requireRole('admin'), nyxtechsController.deleteBot);
router.get('/admin/boost/orders', requireRole('admin'), nyxtechsController.listBoostOrders);
router.get(
  '/admin/boost/orders/:id/refresh',
  requireRole('admin'),
  nyxtechsController.refreshBoostOrder
);
router.post(
  '/admin/orders/:orderId/reconcile',
  requireRole('admin'),
  validateOrderIdParam,
  nyxtechsController.reconcileOrder
);

module.exports = router;

