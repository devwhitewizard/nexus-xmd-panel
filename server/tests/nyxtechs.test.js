process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_unit_tests_32_chars';
process.env.BWM_API_KEY = 'test_bwm_secret_key_never_expose';
process.env.ENCRYPTION_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../src/config/db');
jest.mock('../src/models/user.model');
jest.mock('../src/models/order.model');
jest.mock('../src/models/auditLog.model');

const db = require('../src/config/db');
const userModel = require('../src/models/user.model');
const orderModel = require('../src/models/order.model');
const auditLogModel = require('../src/models/auditLog.model');
const nyxtechsClient = require('../src/services/nyxtechs/nyxtechs.client');
const nyxtechsBoostService = require('../src/services/nyxtechs/nyxtechs.boost.service');
const { redactSensitive } = require('../src/utils/logger');
const { createApp } = require('../src/app');

const app = createApp();

const ADMIN_USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'admin@nexus.local',
  username: 'admin',
  role: 'admin',
  is_active: true,
};

const CUSTOMER_USER = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'alice@nexus.local',
  username: 'alice',
  role: 'customer',
  is_active: true,
};

const ORDER_UUID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

function makeToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, username: user.username }, process.env.JWT_SECRET, {
    expiresIn: '1h',
  });
}

const ADMIN_TOKEN = makeToken(ADMIN_USER);
const CUSTOMER_TOKEN = makeToken(CUSTOMER_USER);

describe('NyxTechs API Provider Integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    nyxtechsClient.resetNyxTechsConfig();
    nyxtechsClient.resetNyxTechsHttpClient();
    nyxtechsBoostService.clearBoostCache();

    userModel.findById.mockImplementation(async (id) => {
      if (id === ADMIN_USER.id) return ADMIN_USER;
      if (id === CUSTOMER_USER.id) return CUSTOMER_USER;
      return null;
    });
    auditLogModel.createAuditLog.mockResolvedValue({ id: 'audit-1' });
  });

  it('reports disabled/missing API key safely without exposing secrets', async () => {
    nyxtechsClient.setNyxTechsConfig({
      enabled: false,
      customerPurchasesEnabled: false,
      baseUrl: 'https://hosting.nyxtechs.net/api/v1',
      apiKey: '',
      timeoutMs: 5000,
    });

    const statusRes = await request(app)
      .get('/api/nyxtechs/admin/status')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.enabled).toBe(false);
    expect(statusRes.body.data.configured).toBe(false);

    const meDisabled = await request(app)
      .get('/api/nyxtechs/admin/me')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(meDisabled.status).toBe(503);
    expect(meDisabled.body.error.code).toBe('NYXTECHS_DISABLED');

    nyxtechsClient.setNyxTechsConfig({
      enabled: true,
      customerPurchasesEnabled: false,
      baseUrl: 'https://hosting.nyxtechs.net/api/v1',
      apiKey: '',
      timeoutMs: 5000,
    });
    const meMissingKey = await request(app)
      .get('/api/nyxtechs/admin/me')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(meMissingKey.status).toBe(503);
    expect(meMissingKey.body.error.code).toBe('NYXTECHS_NOT_CONFIGURED');
  });

  it('blocks customer paid endpoints until billing policy is explicitly enabled', async () => {
    nyxtechsClient.setNyxTechsConfig({
      enabled: true,
      customerPurchasesEnabled: false,
      baseUrl: 'https://hosting.nyxtechs.net/api/v1',
      apiKey: 'nyx_test_secret_key',
      timeoutMs: 5000,
    });

    const deployBlocked = await request(app)
      .post('/api/nyxtechs/bots/deploy-template')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`)
      .send({ botTemplateId: 'tpl-1', botName: 'my-bot', sessionVar: 'sec', months: 1 });
    expect(deployBlocked.status).toBe(503);
    expect(deployBlocked.body.error.code).toBe('NYXTECHS_BILLING_POLICY_REQUIRED');

    const boostBlocked = await request(app)
      .post('/api/nyxtechs/boost/order')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`)
      .send({ serviceId: '1', link: 'https://instagram.com/p/123', quantity: 100 });
    expect(boostBlocked.status).toBe(503);
    expect(boostBlocked.body.error.code).toBe('NYXTECHS_BILLING_POLICY_REQUIRED');
  });

  it('sends Bearer authorization header, rejects non-JSON responses, and handles 402 INSUFFICIENT_COINS', async () => {
    nyxtechsClient.setNyxTechsConfig({
      enabled: true,
      customerPurchasesEnabled: true,
      baseUrl: 'https://hosting.nyxtechs.net/api/v1',
      apiKey: 'nyx_live_secret_key_xyz',
      timeoutMs: 5000,
    });

    const mockHttp = {
      request: jest.fn().mockResolvedValue({
        data: { data: { username: 'reseller_nyx', balanceTx: 120 } },
      }),
    };
    nyxtechsClient.setNyxTechsHttpClient(mockHttp);

    const meRes = await request(app)
      .get('/api/nyxtechs/admin/me')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(meRes.status).toBe(200);
    expect(mockHttp.request).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer nyx_live_secret_key_xyz',
        }),
      })
    );
    expect(JSON.stringify(meRes.body)).not.toContain('nyx_live_secret_key_xyz');

    // Non-JSON response
    mockHttp.request.mockResolvedValueOnce({ data: '<html>502 Bad Gateway</html>' });
    const badJson = await request(app)
      .get('/api/nyxtechs/admin/me')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(badJson.status).toBe(502);
    expect(badJson.body.error.code).toBe('NYXTECHS_INVALID_RESPONSE');

    // 402 INSUFFICIENT_COINS
    mockHttp.request.mockRejectedValueOnce({
      response: {
        status: 402,
        data: {
          code: 'INSUFFICIENT_COINS',
          message: 'Not enough TX coins',
          requiredTx: 50,
          balanceTx: 10,
          shortfallTx: 40,
        },
      },
    });
    await expect(nyxtechsClient.deployBotTemplate({
      botTemplateId: 'tpl-1',
      botName: 'bot-1',
      sessionVar: 'secret',
      months: 1,
    })).rejects.toMatchObject({
      statusCode: 402,
      code: 'INSUFFICIENT_COINS',
      details: {
        upstreamCode: 'INSUFFICIENT_COINS',
        requiredTx: 50,
        balanceTx: 10,
        shortfallTx: 40,
      },
    });
  });

  it('caches boost catalogue for 12 minutes with currency-aware keys', async () => {
    nyxtechsClient.setNyxTechsConfig({
      enabled: true,
      customerPurchasesEnabled: false,
      baseUrl: 'https://hosting.nyxtechs.net/api/v1',
      apiKey: 'nyx_test_secret_key',
      timeoutMs: 5000,
    });

    const mockHttp = {
      request: jest
        .fn()
        .mockResolvedValueOnce({
          data: { data: { currency: 'KES', services: [{ id: '1', name: 'Followers', min: 10, max: 1000 }] } },
        })
        .mockResolvedValueOnce({
          data: { data: { currency: 'USD', services: [{ id: '1', name: 'Followers', min: 10, max: 1000 }] } },
        }),
    };
    nyxtechsClient.setNyxTechsHttpClient(mockHttp);

    const kes1 = await request(app)
      .get('/api/nyxtechs/boost/services?currency=KES')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`);
    expect(kes1.status).toBe(200);
    expect(kes1.body.data.cached).toBe(false);

    const kes2 = await request(app)
      .get('/api/nyxtechs/boost/services?currency=KES')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`);
    expect(kes2.status).toBe(200);
    expect(kes2.body.data.cached).toBe(true);

    // Different currency must NOT hit KES cache
    const usd1 = await request(app)
      .get('/api/nyxtechs/boost/services?currency=USD')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`);
    expect(usd1.status).toBe(200);
    expect(usd1.body.data.cached).toBe(false);
    expect(mockHttp.request).toHaveBeenCalledTimes(2);
  });

  it('validates bot deployment months (1-9), boost quantity min/max, and DB idempotency + uncertain timeout', async () => {
    nyxtechsClient.setNyxTechsConfig({
      enabled: true,
      customerPurchasesEnabled: true,
      baseUrl: 'https://hosting.nyxtechs.net/api/v1',
      apiKey: 'nyx_test_secret_key',
      timeoutMs: 5000,
    });

    const badMonths = await request(app)
      .post('/api/nyxtechs/bots/deploy-template')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`)
      .send({ botTemplateId: 'tpl-1', botName: 'bot-1', sessionVar: 'sec', months: 12 });
    expect(badMonths.status).toBe(400);

    // Mock DB transaction lock for valid deploy that times out
    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rows: [] }) // SELECT ... FOR UPDATE
        .mockResolvedValueOnce({ rows: [{ id: ORDER_UUID, status: 'pending', request_payload: {} }] }),
    };
    db.withTransaction.mockImplementation(async (cb) => cb(mockClient));

    const timeoutErr = new Error('timeout');
    timeoutErr.code = 'ECONNABORTED';
    const mockHttp = { request: jest.fn().mockRejectedValue(timeoutErr) };
    nyxtechsClient.setNyxTechsHttpClient(mockHttp);

    const deployTimeout = await request(app)
      .post('/api/nyxtechs/bots/deploy-template')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`)
      .send({ botTemplateId: 'tpl-1', botName: 'bot-1', sessionVar: 'super_secret_session', months: 3 });

    expect(deployTimeout.status).toBe(502);
    expect(deployTimeout.body.error.code).toBe('UNCERTAIN_PAID_OPERATION');
    expect(mockHttp.request).toHaveBeenCalledTimes(1); // Zero retries
    expect(orderModel.updateOrder).toHaveBeenCalledWith(
      ORDER_UUID,
      expect.objectContaining({ status: 'uncertain' })
    );
    // Ensure sessionVar was never persisted in DB insert
    const insertCallParams = mockClient.query.mock.calls[1][1];
    expect(JSON.stringify(insertCallParams)).not.toContain('super_secret_session');

    // Boost quantity range check
    mockHttp.request.mockResolvedValueOnce({
      data: { data: { services: [{ id: 'svc-1', min: 50, max: 500 }] } },
    });
    const badQty = await request(app)
      .post('/api/nyxtechs/boost/order')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`)
      .send({ serviceId: 'svc-1', link: 'https://instagram.com/p/123', quantity: 10 });
    expect(badQty.status).toBe(400);
    expect(badQty.body.error.code).toBe('INVALID_QUANTITY_RANGE');
  });

  it('enforces admin authorization and confirmation on NyxTechs bot stop/restart/delete and redacts sessionVar', async () => {
    nyxtechsClient.setNyxTechsConfig({
      enabled: true,
      customerPurchasesEnabled: false,
      baseUrl: 'https://hosting.nyxtechs.net/api/v1',
      apiKey: 'nyx_test_secret_key',
      timeoutMs: 5000,
    });

    const custDelete = await request(app)
      .delete('/api/nyxtechs/admin/bots/bot-1')
      .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`)
      .send({ confirmed: true });
    expect(custDelete.status).toBe(403);

    const unconfirmedDelete = await request(app)
      .delete('/api/nyxtechs/admin/bots/bot-1')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`)
      .send({});
    expect(unconfirmedDelete.status).toBe(400);
    expect(unconfirmedDelete.body.error.code).toBe('CONFIRMATION_REQUIRED');

    const cleaned = redactSensitive({
      nyxtechs_api_key: 'nyx_secret',
      sessionVar: 'session_secret_value',
    });
    expect(cleaned.nyxtechs_api_key).toBe('[REDACTED]');
    expect(cleaned.sessionVar).toBe('[REDACTED]');
  });
});

