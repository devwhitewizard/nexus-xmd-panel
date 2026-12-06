const express = require('express');
const rateLimit = require('express-rate-limit');
const adminController = require('../controllers/admin.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/role.middleware');
const {
  validateUuidParam,
  validateCustomerStatusUpdate,
} = require('../validators/admin.validator');
const { env } = require('../config/env');

const router = express.Router();

const adminMutationLimiter = rateLimit({
  windowMs: env.rateLimit.windowMs,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many administrative requests, please slow down',
    error: { code: 'RATE_LIMIT_EXCEEDED', details: {} },
  },
});

router.use(authenticate, requireRole('admin'));

// Orders (existing list extended + new detail view)
router.get('/orders', adminController.listOrders);
router.get('/orders/:id', validateUuidParam('id'), adminController.getOrderDetails);

// Users & Customer Management
router.get('/users', adminController.listUsers);
router.get('/customers', adminController.listCustomers);
router.get('/customers/:id', validateUuidParam('id'), adminController.getCustomerDetails);
router.patch(
  '/customers/:id/status',
  adminMutationLimiter,
  validateUuidParam('id'),
  validateCustomerStatusUpdate,
  adminController.updateCustomerStatus
);
router.get('/customers/:id/history', validateUuidParam('id'), adminController.getCustomerHistory);

// Server Administration (reuses Phase 8 serverManagementService)
router.get('/servers', adminController.listServers);
router.get('/servers/:id', validateUuidParam('id'), adminController.getServerDetails);
router.post(
  '/servers/:id/power/start',
  adminMutationLimiter,
  validateUuidParam('id'),
  adminController.startServer
);
router.post(
  '/servers/:id/power/stop',
  adminMutationLimiter,
  validateUuidParam('id'),
  adminController.stopServer
);
router.post(
  '/servers/:id/power/restart',
  adminMutationLimiter,
  validateUuidParam('id'),
  adminController.restartServer
);
router.get('/servers/:id/resources', validateUuidParam('id'), adminController.getServerResources);

// Monitoring & Diagnostics
router.get('/dashboard/summary', adminController.getDashboardSummary);
router.get('/monitoring/providers', adminController.getProviderHealth);
router.get('/monitoring/health', adminController.getSystemHealth);

// Append-only Audit Logs & Settings
router.get('/audit-logs', adminController.listAuditLogs);
router.get('/settings', adminController.getSettings);
router.put('/settings', adminMutationLimiter, adminController.upsertSetting);

module.exports = router;
