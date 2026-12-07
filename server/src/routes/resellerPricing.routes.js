const express = require('express');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/role.middleware');
const controller = require('../controllers/resellerPricing.controller');
const validator = require('../validators/customBots.validator');

const router = express.Router();

router.use(authenticate);

// --- Customer Catalogue & Order Routes ---
router.get('/templates', controller.listPublicTemplates);
router.post('/templates/:entryId/purchase', controller.purchaseTemplate);
router.get('/boost-services', controller.listPublicBoostServices);
router.post('/boost-services/:entryId/purchase', controller.purchaseBoostService);

// --- Admin Exchange Rates, Catalogue Pricing & Revenue Reports ---
router.get('/admin/exchange-rates', requireRole('admin'), controller.listExchangeRatesAdmin);
router.put('/admin/exchange-rates', requireRole('admin'), validator.validateExchangeRate, controller.setExchangeRateAdmin);

router.get('/admin/templates', requireRole('admin'), controller.listTemplatesAdmin);
router.post('/admin/templates', requireRole('admin'), validator.validateTemplateCatalogue, controller.createTemplateAdmin);
router.patch('/admin/templates/:entryId', requireRole('admin'), controller.updateTemplateAdmin);

router.get('/admin/boost-services', requireRole('admin'), controller.listBoostAdmin);
router.post('/admin/boost-services', requireRole('admin'), validator.validateBoostCatalogue, controller.createBoostAdmin);
router.patch('/admin/boost-services/:entryId', requireRole('admin'), controller.updateBoostAdmin);

router.get('/admin/reports/revenue', requireRole('admin'), controller.getRevenueReportAdmin);

module.exports = router;

