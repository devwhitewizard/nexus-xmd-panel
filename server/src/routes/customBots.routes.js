const express = require('express');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/role.middleware');
const { env } = require('../config/env');
const controller = require('../controllers/customBots.controller');
const validator = require('../validators/customBots.validator');

const router = express.Router();

router.use(authenticate);

// --- Admin Routes (placed before /:botId parameter routes) ---
router.get('/admin/runtime/health', requireRole('admin'), controller.getRuntimeHealthAdmin);
router.get('/admin/deployments', requireRole('admin'), controller.listDeploymentsAdmin);
router.get('/admin/deployments/:deploymentId', requireRole('admin'), controller.getDeploymentAdmin);
router.post('/admin/deployments/:deploymentId/reconcile', requireRole('admin'), controller.reconcileDeploymentAdmin);

router.get('/admin', requireRole('admin'), controller.listBotsAdmin);
router.post('/admin', requireRole('admin'), validator.validateCreateCustomBot, controller.createBotAdmin);
router.get('/admin/:botId', requireRole('admin'), controller.getBotAdmin);
router.patch('/admin/:botId', requireRole('admin'), validator.validateUpdateCustomBot, controller.updateBotAdmin);
router.post('/admin/:botId/publish', requireRole('admin'), controller.publishBotAdmin);
router.post('/admin/:botId/unpublish', requireRole('admin'), controller.unpublishBotAdmin);
router.post('/admin/:botId/availability', requireRole('admin'), controller.setAvailabilityAdmin);
router.post('/admin/:botId/archive', requireRole('admin'), controller.archiveBotAdmin);

router.post(
  '/admin/:botId/versions',
  requireRole('admin'),
  express.raw({
    type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
    limit: env.customBots.maxUploadBytes + 1024 * 1024,
  }),
  validator.validateUploadVersion,
  controller.uploadVersionAdmin
);
router.get('/admin/:botId/versions/:versionId', requireRole('admin'), controller.getVersionStatusAdmin);

// --- Customer Deployment Routes ---
router.get('/deployments', controller.listMyDeployments);
router.get('/deployments/:deploymentId', controller.getMyDeployment);
router.post('/deployments/:deploymentId/stop', controller.stopMyDeployment);
router.post('/deployments/:deploymentId/restart', controller.restartMyDeployment);

// --- Customer Catalogue & Deploy Routes ---
router.get('/', controller.listPublicBots);
router.get('/:botId', controller.getPublicBot);
router.post('/:botId/deploy', validator.validateDeployCustomBot, controller.deployCustomBot);

module.exports = router;

