const pricingModel = require('../../models/resellerPricing.model');
const auditLogModel = require('../../models/auditLog.model');
const billingService = require('./resellerBilling.service');
const nyxtechsBoostService = require('../nyxtechs/nyxtechs.boost.service');
const nyxtechsBotsService = require('../nyxtechs/nyxtechs.bots.service');
const { env } = require('../../config/env');
const {
  AppError,
  BadRequestError,
  NotFoundError,
} = require('../../utils/errors');

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

// --- Exchange Rates ---
async function setExchangeRate(adminUser, { fromCurrency, toCurrency, rate, source, isActive }, reqMeta = {}) {
  const record = await pricingModel.upsertExchangeRate({
    fromCurrency,
    toCurrency,
    rate,
    source: source || 'admin_manual',
    isActive: isActive !== undefined ? Boolean(isActive) : true,
    updatedBy: adminUser.id,
  });

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'RESELLER_EXCHANGE_RATE_UPDATED',
    resourceType: 'reseller_exchange_rate',
    resourceId: record.id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    details: { fromCurrency: record.from_currency, toCurrency: record.to_currency, rate: record.rate, source: record.source },
  });

  return record;
}

async function listExchangeRates() {
  return pricingModel.listExchangeRates();
}

// --- NyxTechs Template Reseller Catalogue (Part 7) ---
async function createTemplateCatalogueEntry(adminUser, payload, reqMeta = {}) {
  const slug = slugify(payload.slug || payload.name);
  if (!slug) {
    throw new BadRequestError('Valid name or slug is required', {}, 'INVALID_SLUG');
  }

  const entry = await pricingModel.createTemplateEntry({
    ...payload,
    slug,
    createdBy: adminUser.id,
  });

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'NYXTECHS_TEMPLATE_CATALOGUE_CREATED',
    resourceType: 'nyxtechs_template_catalogue',
    resourceId: entry.id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    details: { slug: entry.slug, sellingPrice: entry.selling_price, currency: entry.currency },
  });

  return entry;
}

async function updateTemplateCatalogueEntry(adminUser, id, updates, reqMeta = {}) {
  const existing = await pricingModel.findTemplateById(id);
  if (!existing) {
    throw new NotFoundError('Template catalogue entry not found', {}, 'TEMPLATE_CATALOGUE_NOT_FOUND');
  }
  if (updates.slug) {
    updates.slug = slugify(updates.slug);
  }
  const updated = await pricingModel.updateTemplateEntry(id, updates);

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'NYXTECHS_TEMPLATE_CATALOGUE_UPDATED',
    resourceType: 'nyxtechs_template_catalogue',
    resourceId: id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    details: { updatedFields: Object.keys(updates) },
  });

  return updated;
}

async function listTemplatesAdmin() {
  return pricingModel.listTemplatesAdmin();
}

async function listTemplatesPublic() {
  return pricingModel.listTemplatesPublic();
}

/**
 * Purchase & deploy a reseller-priced NyxTechs template catalogue entry.
 * Keeps NYXTECHS_CUSTOMER_PURCHASES_ENABLED=false guard intact.
 */
async function purchaseTemplateCatalogueEntry(user, entryId, { botName, sessionVar, months, idempotencyKey }, reqMeta = {}) {
  if (!env.nyxtechs.customerPurchasesEnabled) {
    throw new AppError(
      'Customer NyxTechs purchases are disabled until billing policy and TX conversion are approved',
      503,
      'NYXTECHS_BILLING_POLICY_REQUIRED'
    );
  }

  const entry = await pricingModel.findTemplateById(entryId);
  if (!entry || !entry.is_enabled) {
    throw new NotFoundError('Template product not found or disabled', {}, 'TEMPLATE_CATALOGUE_NOT_FOUND');
  }

  const unitSellingPrice = Number(entry.selling_price);
  const totalSellingPrice = Math.round(unitSellingPrice * months * 10000) / 10000;
  const wholesaleTxCost = entry.wholesale_tx_cost !== null ? Number(entry.wholesale_tx_cost) * months : null;

  let exchangeRateConversion = null;
  if (wholesaleTxCost !== null && entry.currency !== 'TX') {
    exchangeRateConversion = await billingService.convertWithConfiguredRate({
      amount: wholesaleTxCost,
      fromCurrency: 'TX',
      toCurrency: entry.currency,
    });
  }

  const pricingSnapshot = billingService.buildPricingSnapshot({
    customerSellingPrice: totalSellingPrice,
    customerCurrency: entry.currency,
    wholesaleCost: wholesaleTxCost,
    wholesaleCurrency: wholesaleTxCost !== null ? 'TX' : null,
    exchangeRateConversion,
    pricingSource: 'nyxtechs_template_catalogue',
    metadata: {
      catalogueEntryId: entry.id,
      months,
      unitSellingPrice,
    },
  });

  const key = idempotencyKey || `nyxtpl:${user.id}:${entry.id}:${botName}:${months}`;
  const charge = await billingService.chargeCustomerWalletAtomically({
    userId: user.id,
    amount: totalSellingPrice,
    currency: entry.currency,
    idempotencyKey: key,
    serviceType: 'nyxtechs_reseller_template',
    providerKey: 'nyxtechs',
    requestPayload: { catalogueEntryId: entry.id, botName, months },
    pricingSnapshot,
    description: `Template bot purchase: ${entry.name} (${months} month(s))`,
  });

  if (!charge.created) {
    return { idempotent_replay: true, order: charge.order };
  }

  try {
    const deployResult = await nyxtechsBotsService.deployTemplate(
      user,
      {
        botTemplateId: entry.upstream_template_id,
        botName,
        sessionVar,
        months,
        idempotencyKey: `${key}:upstream`,
      },
      reqMeta
    );

    if (wholesaleTxCost !== null) {
      await billingService.recordProviderCostTransaction({
        orderId: charge.order.id,
        amount: wholesaleTxCost,
        currency: 'TX',
        reference: deployResult?.bot?.id || deployResult?.id || null,
        description: `NyxTechs wholesale TX cost for template ${entry.name}`,
      });
    }

    return { order: charge.order, deployment: deployResult, pricingSnapshot };
  } catch (err) {
    if (!err.isUncertain) {
      await billingService.refundCustomerOrderAtomically({
        orderId: charge.order.id,
        reason: `Upstream NyxTechs template deployment failed: ${err.message}`,
      });
    }
    throw err;
  }
}

// --- NyxTechs Boost Reseller Catalogue (Part 8) ---
async function createBoostCatalogueEntry(adminUser, payload, reqMeta = {}) {
  const slug = slugify(payload.slug || payload.name);
  if (!slug) {
    throw new BadRequestError('Valid name or slug is required', {}, 'INVALID_SLUG');
  }
  if (payload.pricingMode === 'fixed' && (payload.sellingPricePer1000 === undefined || payload.sellingPricePer1000 === null)) {
    throw new BadRequestError('sellingPricePer1000 is required for fixed pricingMode', {}, 'INVALID_PRICING_CONFIG');
  }
  if (payload.pricingMode === 'markup_percent' && (payload.markupPercent === undefined || payload.markupPercent === null)) {
    throw new BadRequestError('markupPercent is required for markup_percent pricingMode', {}, 'INVALID_PRICING_CONFIG');
  }

  const entry = await pricingModel.createBoostEntry({
    ...payload,
    slug,
    createdBy: adminUser.id,
  });

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'NYXTECHS_BOOST_CATALOGUE_CREATED',
    resourceType: 'nyxtechs_boost_catalogue',
    resourceId: entry.id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    details: { slug: entry.slug, pricingMode: entry.pricing_mode, currency: entry.currency },
  });

  return entry;
}

async function updateBoostCatalogueEntry(adminUser, id, updates, reqMeta = {}) {
  const existing = await pricingModel.findBoostById(id);
  if (!existing) {
    throw new NotFoundError('Boost catalogue entry not found', {}, 'BOOST_CATALOGUE_NOT_FOUND');
  }
  if (updates.slug) {
    updates.slug = slugify(updates.slug);
  }
  const updated = await pricingModel.updateBoostEntry(id, updates);

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: 'NYXTECHS_BOOST_CATALOGUE_UPDATED',
    resourceType: 'nyxtechs_boost_catalogue',
    resourceId: id,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    details: { updatedFields: Object.keys(updates) },
  });

  return updated;
}

async function listBoostAdmin() {
  return pricingModel.listBoostAdmin();
}

async function listBoostPublic() {
  return pricingModel.listBoostPublic();
}

/**
 * Calculate customer charge & provider cost for a boost catalogue entry without assuming
 * upstream catalogue price equals customer selling price.
 */
async function quoteBoostEntry(entry, quantity, upstreamServices = []) {
  if (!Number.isInteger(quantity) || quantity < entry.min_quantity || quantity > entry.max_quantity) {
    throw new BadRequestError(
      `quantity must be between ${entry.min_quantity} and ${entry.max_quantity}`,
      { min: entry.min_quantity, max: entry.max_quantity },
      'INVALID_QUANTITY'
    );
  }

  const upstream = upstreamServices.find(
    (s) => String(s.id ?? s.serviceId ?? s.service) === String(entry.upstream_service_id)
  );
  const upstreamRatePer1000 = upstream && (upstream.rate !== undefined || upstream.price !== undefined)
    ? Number(upstream.rate ?? upstream.price)
    : null;
  const upstreamCurrency = upstream?.currency ? String(upstream.currency).toUpperCase() : 'TX';
  const wholesaleCost = upstreamRatePer1000 !== null
    ? Math.round(((upstreamRatePer1000 * quantity) / 1000) * 10000) / 10000
    : null;

  let exchangeRateConversion = null;
  let customerSellingPrice;

  if (entry.pricing_mode === 'fixed') {
    customerSellingPrice = Math.round(((Number(entry.selling_price_per_1000) * quantity) / 1000) * 10000) / 10000;
    if (wholesaleCost !== null && upstreamCurrency !== entry.currency) {
      exchangeRateConversion = await billingService.convertWithConfiguredRate({
        amount: wholesaleCost,
        fromCurrency: upstreamCurrency,
        toCurrency: entry.currency,
      });
    }
  } else {
    if (wholesaleCost === null) {
      throw new AppError(
        'Upstream service rate unavailable to calculate markup_percent boost price',
        503,
        'UPSTREAM_RATE_UNAVAILABLE'
      );
    }
    exchangeRateConversion = await billingService.convertWithConfiguredRate({
      amount: wholesaleCost,
      fromCurrency: upstreamCurrency,
      toCurrency: entry.currency,
    });
    const multiplier = 1 + Number(entry.markup_percent || 0) / 100;
    customerSellingPrice = Math.round(exchangeRateConversion.convertedAmount * multiplier * 10000) / 10000;
  }

  return billingService.buildPricingSnapshot({
    customerSellingPrice,
    customerCurrency: entry.currency,
    wholesaleCost,
    wholesaleCurrency: wholesaleCost !== null ? upstreamCurrency : null,
    exchangeRateConversion,
    pricingSource: `nyxtechs_boost_${entry.pricing_mode}`,
    metadata: {
      catalogueEntryId: entry.id,
      quantity,
    },
  });
}

async function purchaseBoostCatalogueEntry(user, entryId, { link, quantity, idempotencyKey }, reqMeta = {}) {
  if (!env.nyxtechs.customerPurchasesEnabled) {
    throw new AppError(
      'Customer NyxTechs boost purchases are disabled until billing policy is approved',
      503,
      'NYXTECHS_BILLING_POLICY_REQUIRED'
    );
  }

  const entry = await pricingModel.findBoostById(entryId);
  if (!entry || !entry.is_enabled) {
    throw new NotFoundError('Boost product not found or disabled', {}, 'BOOST_CATALOGUE_NOT_FOUND');
  }

  const cachedServices = await nyxtechsBoostService.getServices({ currency: entry.currency });
  const pricingSnapshot = await quoteBoostEntry(entry, quantity, cachedServices.services || []);

  const key = idempotencyKey || `nyxboostcat:${user.id}:${entry.id}:${quantity}:${Date.now()}`;
  const charge = await billingService.chargeCustomerWalletAtomically({
    userId: user.id,
    amount: pricingSnapshot.customer_selling_price,
    currency: pricingSnapshot.customer_currency,
    idempotencyKey: key,
    serviceType: 'nyxtechs_reseller_boost',
    providerKey: 'nyxtechs',
    requestPayload: { catalogueEntryId: entry.id, link, quantity },
    pricingSnapshot,
    description: `Boost purchase: ${entry.name} (qty ${quantity})`,
  });

  if (!charge.created) {
    return { idempotent_replay: true, order: charge.order };
  }

  try {
    const orderResult = await nyxtechsBoostService.placeOrder(
      user,
      {
        serviceId: entry.upstream_service_id,
        link,
        quantity,
        currency: entry.currency,
        idempotencyKey: `${key}:upstream`,
      },
      reqMeta
    );

    if (pricingSnapshot.wholesale_cost !== null) {
      await billingService.recordProviderCostTransaction({
        orderId: charge.order.id,
        amount: pricingSnapshot.wholesale_cost,
        currency: pricingSnapshot.wholesale_currency || 'TX',
        reference: orderResult?.order?.bwm_order_ref || null,
        description: `NyxTechs boost wholesale cost for ${entry.name}`,
      });
    }

    return { order: charge.order, upstreamResult: orderResult, pricingSnapshot };
  } catch (err) {
    if (!err.isUncertain) {
      await billingService.refundCustomerOrderAtomically({
        orderId: charge.order.id,
        reason: `Upstream NyxTechs boost order failed: ${err.message}`,
      });
    }
    throw err;
  }
}

async function getRevenueAndCostReport(filters = {}) {
  return pricingModel.getRevenueAndCostReport(filters);
}

module.exports = {
  setExchangeRate,
  listExchangeRates,
  createTemplateCatalogueEntry,
  updateTemplateCatalogueEntry,
  listTemplatesAdmin,
  listTemplatesPublic,
  purchaseTemplateCatalogueEntry,
  createBoostCatalogueEntry,
  updateBoostCatalogueEntry,
  listBoostAdmin,
  listBoostPublic,
  quoteBoostEntry,
  purchaseBoostCatalogueEntry,
  getRevenueAndCostReport,
};

