const { URL } = require('url');
const axios = require('axios');
const { env } = require('../../config/env');
const { logger } = require('../../utils/logger');
const {
  AppError,
  BadRequestError,
  ForbiddenError,
  InsufficientBalanceError,
  NotFoundError,
  UncertainOperationError,
  UpstreamError,
} = require('../../utils/errors');

let customHttpClient = null;
let configOverride = null;

function getConfig() {
  return configOverride || env.nyxtechs;
}

function setNyxTechsConfig(override) {
  configOverride = override;
}

function resetNyxTechsConfig() {
  configOverride = null;
}

function setNyxTechsHttpClient(client) {
  customHttpClient = client;
}

function resetNyxTechsHttpClient() {
  customHttpClient = null;
}

function assertValidBaseUrl(baseUrl) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new AppError('NYXTECHS_BASE_URL is not a valid URL', 500, 'NYXTECHS_INVALID_CONFIG');
  }
  if (parsed.protocol !== 'https:') {
    throw new AppError('NYXTECHS_BASE_URL must use HTTPS', 500, 'NYXTECHS_HTTPS_REQUIRED');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function getProviderStatus() {
  const cfg = getConfig();
  let urlValid = false;
  try {
    assertValidBaseUrl(cfg.baseUrl);
    urlValid = true;
  } catch {
    urlValid = false;
  }

  return {
    provider: 'nyxtechs',
    enabled: Boolean(cfg.enabled),
    configured: Boolean(cfg.apiKey && cfg.apiKey.trim().length > 0 && urlValid),
    customer_purchases_enabled: Boolean(cfg.customerPurchasesEnabled),
    base_url: urlValid ? cfg.baseUrl : null,
  };
}

function normalizeNyxTechsError(error, { method, url, isPaid = false, isMutating = false }) {
  if (!error.response) {
    const reason = error.code || error.message || 'NETWORK_ERROR';
    logger.error('NyxTechs API network/timeout failure', { method, url, isPaid, isMutating, reason });

    if (isPaid || isMutating) {
      return new UncertainOperationError(
        'NyxTechs API timed out or failed during a mutating/paid operation; reconcile before retrying',
        { reason, method, url, provider: 'nyxtechs' }
      );
    }

    return new UpstreamError('Unable to reach NyxTechs API', 502, 'NYXTECHS_NETWORK_ERROR', {
      reason,
    });
  }

  const { status, data } = error.response;
  const upstreamMessage =
    (data && (data.message || data.error?.message || (typeof data.error === 'string' ? data.error : null))) ||
    `NyxTechs API returned HTTP ${status}`;
  const upstreamCode = data?.code || data?.error?.code || null;

  logger.warn('NyxTechs API error response', { method, url, status, upstreamCode, isPaid });

  if (status === 402 || upstreamCode === 'INSUFFICIENT_COINS') {
    const txDetails = {
      ...(upstreamCode ? { upstreamCode } : { upstreamCode: 'INSUFFICIENT_COINS' }),
      requiredTx: data?.requiredTx ?? data?.error?.details?.requiredTx ?? null,
      balanceTx: data?.balanceTx ?? data?.error?.details?.balanceTx ?? null,
      shortfallTx: data?.shortfallTx ?? data?.error?.details?.shortfallTx ?? null,
    };
    return new InsufficientBalanceError(
      upstreamMessage || 'Insufficient NyxTechs TX balance',
      txDetails,
      'INSUFFICIENT_COINS'
    );
  }

  if (status === 400 || status === 422) {
    return new BadRequestError(upstreamMessage, { upstreamCode }, upstreamCode || 'NYXTECHS_BAD_REQUEST');
  }
  if (status === 401) {
    return new UpstreamError(
      'Invalid NyxTechs API credentials',
      401,
      'NYXTECHS_INVALID_CREDENTIALS'
    );
  }
  if (status === 403) {
    return new ForbiddenError(upstreamMessage, { upstreamCode }, 'NYXTECHS_FORBIDDEN');
  }
  if (status === 404) {
    return new NotFoundError(upstreamMessage, { upstreamCode }, 'NYXTECHS_NOT_FOUND');
  }

  if ((isPaid || isMutating) && status >= 500) {
    return new UncertainOperationError(
      `NyxTechs API returned HTTP ${status} during a mutating/paid operation; reconcile before retrying`,
      { upstreamStatus: status, method, url, provider: 'nyxtechs' }
    );
  }

  return new UpstreamError(upstreamMessage, 502, 'NYXTECHS_UPSTREAM_ERROR', {
    upstreamStatus: status,
    ...(upstreamCode ? { upstreamCode } : {}),
  });
}

/**
 * Execute a centralized NyxTechs API request.
 * Never logs API keys, authorization headers, or sensitive request bodies.
 * Never retries mutating or paid operations.
 */
async function request({
  method,
  url,
  data = undefined,
  params = undefined,
  isPaid = false,
  isMutating = false,
}) {
  const cfg = getConfig();
  if (!cfg.enabled) {
    throw new AppError(
      'NyxTechs provider is currently disabled',
      503,
      'NYXTECHS_DISABLED'
    );
  }

  if (!cfg.apiKey || cfg.apiKey.trim().length === 0) {
    throw new AppError(
      'NYXTECHS_API_KEY is not configured',
      503,
      'NYXTECHS_NOT_CONFIGURED'
    );
  }

  const baseUrl = assertValidBaseUrl(cfg.baseUrl);
  const cleanPath = url.startsWith('/') ? url : `/${url}`;

  try {
    const client =
      customHttpClient ||
      axios.create({
        baseURL: baseUrl,
        timeout: cfg.timeoutMs,
        maxRedirects: 0,
        headers: {
          Authorization: `Bearer ${cfg.apiKey.trim()}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
      });

    const response = await client.request({
      method,
      url: customHttpClient ? `${baseUrl}${cleanPath}` : cleanPath,
      headers: {
        Authorization: `Bearer ${cfg.apiKey.trim()}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      ...(data !== undefined ? { data } : {}),
      ...(params !== undefined ? { params } : {}),
      timeout: cfg.timeoutMs,
      maxRedirects: 0,
    });

    if (!response.data || typeof response.data !== 'object') {
      throw new UpstreamError(
        'NyxTechs API returned an unexpected non-JSON response',
        502,
        'NYXTECHS_INVALID_RESPONSE'
      );
    }

    return response.data;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw normalizeNyxTechsError(error, { method, url: cleanPath, isPaid, isMutating });
  }
}

// Documented Account endpoint
function getMe() {
  return request({ method: 'GET', url: '/me' });
}

// Documented Bot Hosting endpoints
function getBotTemplates() {
  return request({ method: 'GET', url: '/bot-templates' });
}

function deployBotTemplate({ botTemplateId, botName, sessionVar, months }) {
  return request({
    method: 'POST',
    url: '/bots/deploy-template',
    data: { botTemplateId, botName, sessionVar, months },
    isPaid: true,
    isMutating: true,
  });
}

function listBots() {
  return request({ method: 'GET', url: '/bots' });
}

function stopBot(id) {
  return request({
    method: 'POST',
    url: `/bots/${encodeURIComponent(id)}/stop`,
    isMutating: true,
  });
}

function restartBot(id) {
  return request({
    method: 'POST',
    url: `/bots/${encodeURIComponent(id)}/restart`,
    isMutating: true,
  });
}

function deleteBot(id) {
  return request({
    method: 'DELETE',
    url: `/bots/${encodeURIComponent(id)}`,
    isMutating: true,
  });
}

// Documented Social Media Boosting endpoints
function getBoostServices(params = {}) {
  return request({ method: 'GET', url: '/boost/services', params });
}

function getBoostCategories() {
  return request({ method: 'GET', url: '/boost/categories' });
}

function placeBoostOrder({ serviceId, link, quantity }) {
  return request({
    method: 'POST',
    url: '/boost/order',
    data: { serviceId, link, quantity },
    isPaid: true,
    isMutating: true,
  });
}

function listBoostOrders(params = {}) {
  return request({ method: 'GET', url: '/boost/orders', params });
}

function refreshBoostOrder(id) {
  return request({
    method: 'GET',
    url: `/boost/orders/${encodeURIComponent(id)}/refresh`,
  });
}

module.exports = {
  getProviderStatus,
  request,
  getMe,
  getBotTemplates,
  deployBotTemplate,
  listBots,
  stopBot,
  restartBot,
  deleteBot,
  getBoostServices,
  getBoostCategories,
  placeBoostOrder,
  listBoostOrders,
  refreshBoostOrder,
  setNyxTechsConfig,
  resetNyxTechsConfig,
  setNyxTechsHttpClient,
  resetNyxTechsHttpClient,
};

