const { URL } = require('url');
const nyxtechsClient = require('./nyxtechs.client');
const { acquireNyxTechsOrderLock } = require('./nyxtechs.bots.service');
const orderModel = require('../../models/order.model');
const auditLogModel = require('../../models/auditLog.model');
const {
  BadRequestError,
  ConflictError,
  NotFoundError,
} = require('../../utils/errors');

const CACHE_TTL_MS = 12 * 60 * 1000; // 12 minutes
const catalogueCache = new Map();

function unwrapData(res) {
  if (res && typeof res === 'object' && res.data !== undefined) {
    return res.data;
  }
  return res;
}

function getCached(key) {
  const entry = catalogueCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    catalogueCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  catalogueCache.set(key, {
    value,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function clearBoostCache() {
  catalogueCache.clear();
}

function buildServicesCacheKey({ search = '', category = '', currency = '' } = {}) {
  return `services:cur=${String(currency).trim().toUpperCase()}|cat=${String(category).trim().toLowerCase()}|q=${String(search).trim().toLowerCase()}`;
}

/**
 * Retrieve boosting services with 12-minute caching keyed by currency, category, and search.
 */
async function getServices({ search, category, currency } = {}) {
  const cacheKey = buildServicesCacheKey({ search, category, currency });
  const cached = getCached(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const params = {};
  if (search) params.search = search;
  if (category) params.category = category;
  if (currency) params.currency = currency;

  const raw = await nyxtechsClient.getBoostServices(params);
  const data = unwrapData(raw);
  const services = Array.isArray(data)
    ? data
    : Array.isArray(data?.services)
      ? data.services
      : [];

  const result = {
    currency: currency || data?.currency || null,
    services,
  };
  setCached(cacheKey, result);
  return { ...result, cached: false };
}

/**
 * Retrieve boosting categories with 12-minute caching.
 */
async function getCategories() {
  const cacheKey = 'categories';
  const cached = getCached(cacheKey);
  if (cached) {
    return { categories: cached, cached: true };
  }

  const raw = await nyxtechsClient.getBoostCategories();
  const data = unwrapData(raw);
  const categories = Array.isArray(data)
    ? data
    : Array.isArray(data?.categories)
      ? data.categories
      : [];

  setCached(cacheKey, categories);
  return { categories, cached: false };
}

/**
 * Place a social media boosting order with quantity min/max validation and DB idempotency.
 */
async function placeOrder(
  user,
  { serviceId, link, quantity, currency, idempotencyKey },
  reqMeta = {}
) {
  let parsedUrl;
  try {
    parsedUrl = new URL(link);
  } catch {
    throw new BadRequestError('link must be a valid URL', {}, 'INVALID_LINK');
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new BadRequestError('link must use http or https', {}, 'INVALID_LINK');
  }

  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new BadRequestError('quantity must be a positive integer', {}, 'INVALID_QUANTITY');
  }

  const { services } = await getServices({ currency });
  const service = services.find(
    (s) => String(s.id ?? s.serviceId) === String(serviceId)
  );
  if (!service) {
    throw new NotFoundError(
      `Boost service "${serviceId}" was not found in the catalogue`,
      {},
      'BOOST_SERVICE_NOT_FOUND'
    );
  }

  const minQty = Number(service.min ?? service.minQuantity ?? 1);
  const maxQty = Number(service.max ?? service.maxQuantity ?? Number.MAX_SAFE_INTEGER);
  if (quantity < minQty || quantity > maxQty) {
    throw new BadRequestError(
      `quantity must be between ${minQty} and ${maxQty} for this service`,
      { min: minQty, max: maxQty },
      'INVALID_QUANTITY_RANGE'
    );
  }

  const key = idempotencyKey || `nyxboost:${user.id}:${serviceId}:${link}:${quantity}`;
  const { created, order } = await acquireNyxTechsOrderLock({
    userId: user.id,
    serviceType: 'nyxtechs_boost_order',
    idempotencyKey: key,
    requestPayload: { serviceId, link, quantity, currency: currency || null },
  });

  if (!created) {
    if (order.status === 'completed') {
      return { idempotent_replay: true, order, result: order.bwm_response };
    }
    throw new ConflictError(
      `Boost order is already ${order.status} for this idempotency key`,
      { order_id: order.id, status: order.status },
      order.status === 'uncertain' ? 'OPERATION_UNCERTAIN' : 'DUPLICATE_OPERATION'
    );
  }

  try {
    const raw = await nyxtechsClient.placeBoostOrder({ serviceId, link, quantity });
    const data = unwrapData(raw);
    const providerOrderId = data?.orderId ?? data?.id ?? data?.order?.id ?? null;

    const updatedOrder = await orderModel.updateOrder(order.id, {
      bwmOrderRef: providerOrderId ? String(providerOrderId) : null,
      status: 'completed',
      bwmResponse: data,
    });

    await auditLogModel.createAuditLog({
      userId: user.id,
      action: 'NYXTECHS_BOOST_ORDER_PLACED',
      resourceType: 'order',
      resourceId: order.id,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      status: 'success',
      details: { provider: 'nyxtechs', serviceId, quantity, providerOrderId },
    });

    return { idempotent_replay: false, order: updatedOrder, result: data };
  } catch (err) {
    const nextStatus = err.isUncertain ? 'uncertain' : 'failed';
    await orderModel.updateOrder(order.id, {
      status: nextStatus,
      errorMessage: err.message,
      bwmResponse: err.details || {},
    });

    await auditLogModel.createAuditLog({
      userId: user.id,
      action: err.isUncertain ? 'NYXTECHS_BOOST_ORDER_UNCERTAIN' : 'NYXTECHS_BOOST_ORDER_FAILED',
      resourceType: 'order',
      resourceId: order.id,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      status: nextStatus,
      details: { provider: 'nyxtechs', code: err.code },
    });

    throw err;
  }
}

async function listOrders(params = {}) {
  const res = await nyxtechsClient.listBoostOrders(params);
  return unwrapData(res);
}

async function refreshOrderStatus(id) {
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new BadRequestError('Valid boost order ID is required', {}, 'INVALID_ORDER_ID');
  }
  const res = await nyxtechsClient.refreshBoostOrder(id.trim());
  return unwrapData(res);
}

module.exports = {
  CACHE_TTL_MS,
  buildServicesCacheKey,
  clearBoostCache,
  getServices,
  getCategories,
  placeOrder,
  listOrders,
  refreshOrderStatus,
};

