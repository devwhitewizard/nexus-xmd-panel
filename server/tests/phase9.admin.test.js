process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_unit_tests_32_chars';
process.env.BWM_API_KEY = 'test_bwm_secret_key_never_expose';
process.env.ENCRYPTION_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../src/config/db');
jest.mock('../src/models/user.model');
jest.mock('../src/models/order.model');
jest.mock('../src/models/transaction.model');
jest.mock('../src/models/panelServer.model');
jest.mock('../src/models/panelConnection.model');
jest.mock('../src/models/panelResource.model');
jest.mock('../src/models/serverPackage.model');
jest.mock('../src/models/provisioning.model');
jest.mock('../src/models/platformSetting.model');
jest.mock('../src/models/auditLog.model');

const db = require('../src/config/db');
const userModel = require('../src/models/user.model');
const orderModel = require('../src/models/order.model');
const transactionModel = require('../src/models/transaction.model');
const panelServerModel = require('../src/models/panelServer.model');
const panelConnectionModel = require('../src/models/panelConnection.model');
const panelResourceModel = require('../src/models/panelResource.model');
const serverPackageModel = require('../src/models/serverPackage.model');
const provisioningModel = require('../src/models/provisioning.model');
const platformSettingModel = require('../src/models/platformSetting.model');
const auditLogModel = require('../src/models/auditLog.model');
const { createApp } = require('../src/app');

const app = createApp();

const ADMIN_USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'admin@nexus.local',
  username: 'admin',
  role: 'admin',
  is_active: true,
};

const CUSTOMER_A = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'alice@nexus.local',
  username: 'alice',
  role: 'customer',
  is_active: true,
  wallet_balance: '10.0000',
  created_at: '2026-11-20T00:00:00.000Z',
};

const ORDER_UUID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const SRV_UUID = '12121212-1212-4121-8121-121212121212';
const CONN_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, username: user.username }, process.env.JWT_SECRET, {
    expiresIn: '1h',
  });
}

const ADMIN_TOKEN = makeToken(ADMIN_USER);
const CUSTOMER_TOKEN = makeToken(CUSTOMER_A);

describe('Phase 9 — Admin Management & Monitoring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    userModel.findById.mockImplementation(async (id) => {
      if (id === ADMIN_USER.id) return ADMIN_USER;
      if (id === CUSTOMER_A.id) return CUSTOMER_A;
      return null;
    });
    auditLogModel.createAuditLog.mockResolvedValue({ id: 'audit-1' });
    platformSettingModel.getSetting.mockResolvedValue(null);
  });

  it('rejects unauthenticated and non-admin requests across all admin endpoints', async () => {
    for (const path of [
      '/api/admin/customers',
      `/api/admin/customers/${CUSTOMER_A.id}`,
      '/api/admin/servers',
      '/api/admin/dashboard/summary',
      '/api/admin/monitoring/providers',
      '/api/admin/monitoring/health',
    ]) {
      const unauth = await request(app).get(path);
      expect(unauth.status).toBe(401);

      const cust = await request(app).get(path).set('Authorization', `Bearer ${CUSTOMER_TOKEN}`);
      expect(cust.status).toBe(403);
    }
  });

  it('lists customers with search/filter and retrieves customer details & history', async () => {
    userModel.findUsersPaginated.mockResolvedValue({ users: [CUSTOMER_A], total: 1 });

    const listRes = await request(app)
      .get('/api/admin/customers?search=alice&status=active&sort=asc')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.total).toBe(1);
    expect(userModel.findUsersPaginated).toHaveBeenCalledWith({
      search: 'alice',
      isActive: true,
      role: 'customer',
      sort: 'asc',
      limit: 20,
      offset: 0,
    });

    db.query
      .mockResolvedValueOnce({ rows: [{ total: 2 }] })
      .mockResolvedValueOnce({ rows: [{ total: 3, completed: 2, pending: 1, failed: 0, uncertain: 0 }] })
      .mockResolvedValueOnce({ rows: [{ currency: 'XD', status: 'completed', count: 2, total_amount: '75.0000' }] });

    const detailRes = await request(app)
      .get(`/api/admin/customers/${CUSTOMER_A.id}`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.summary.server_count).toBe(2);
    expect(detailRes.body.data.customer.password_hash).toBeUndefined();
  });

  it('suspends/reactivates customers, rejects duplicate transitions, and protects last active admin', async () => {
    userModel.updateActiveStatus.mockResolvedValue({ ...CUSTOMER_A, is_active: false });

    const suspendRes = await request(app)
      .patch(`/api/admin/customers/${CUSTOMER_A.id}/status`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`)
      .send({ action: 'suspend', reason: 'Abuse review' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.customer.is_active).toBe(false);
    expect(auditLogModel.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CUSTOMER_ACCOUNT_SUSPENDED' })
    );

    // Invalid transition when already active
    const dupActivate = await request(app)
      .patch(`/api/admin/customers/${CUSTOMER_A.id}/status`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`)
      .send({ action: 'activate' });
    expect(dupActivate.status).toBe(409);
    expect(dupActivate.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Last admin protection
    userModel.countActiveAdmins.mockResolvedValue(1);
    const lastAdmin = await request(app)
      .patch(`/api/admin/customers/${ADMIN_USER.id}/status`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`)
      .send({ action: 'suspend' });
    expect(lastAdmin.status).toBe(409);
    expect(lastAdmin.body.error.code).toBe('LAST_ADMIN_PROTECTION');
  });

  it('lists servers and retrieves admin server details, rejecting unsupported BWM power action', async () => {
    const bwmServer = {
      id: SRV_UUID,
      user_id: CUSTOMER_A.id,
      order_id: ORDER_UUID,
      provider_key: 'bwm-xmd',
      connection_id: null,
      package_id: null,
      server_name: 'alice-bwm',
      status: 'active',
    };
    panelServerModel.findPaginated.mockResolvedValue({ servers: [bwmServer], total: 1 });

    const listRes = await request(app)
      .get('/api/admin/servers?provider_key=bwm-xmd')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.servers).toHaveLength(1);

    panelServerModel.findById.mockResolvedValue(bwmServer);
    provisioningModel.findLatestByOrderId.mockResolvedValue(null);

    const detailRes = await request(app)
      .get(`/api/admin/servers/${SRV_UUID}`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.owner.email).toBe(CUSTOMER_A.email);

    const bwmPower = await request(app)
      .post(`/api/admin/servers/${SRV_UUID}/power/start`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(bwmPower.status).toBe(501);
    expect(bwmPower.body.error.code).toBe('UNSUPPORTED_PROVIDER_CAPABILITY');
  });

  it('retrieves admin order details with immutable snapshot and transactions', async () => {
    orderModel.findById.mockResolvedValue({
      id: ORDER_UUID,
      user_id: CUSTOMER_A.id,
      package_id: null,
      status: 'completed',
      provider_assignment_snapshot: { provider_key: 'bwm-xmd', agreed_price: '50.0000' },
    });
    db.query.mockResolvedValueOnce({ rows: [{ id: 'tx-1', amount: '50.0000', currency: 'XD' }] });
    provisioningModel.findLatestByOrderId.mockResolvedValue(null);
    panelServerModel.findByOrderId.mockResolvedValue(null);

    const res = await request(app)
      .get(`/api/admin/orders/${ORDER_UUID}`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.body.data.order.provider_assignment_snapshot.agreed_price).toBe('50.0000');
    expect(res.body.data.transactions).toHaveLength(1);
  });

  it('computes dashboard summary with currency-grouped transactions and provider health states', async () => {
    db.query
      .mockResolvedValueOnce({ rows: [{ total: 10, active: 9, suspended: 1 }] }) // customers
      .mockResolvedValueOnce({ rows: [] }) // recent customers
      .mockResolvedValueOnce({ rows: [{ total: 4 }] }) // server total
      .mockResolvedValueOnce({ rows: [{ provider_key: 'pterodactyl', count: 3 }, { provider_key: 'bwm-xmd', count: 1 }] })
      .mockResolvedValueOnce({ rows: [{ status: 'active', count: 4 }] })
      .mockResolvedValueOnce({ rows: [] }) // recent servers
      .mockResolvedValueOnce({ rows: [{ total: 6, pending: 1, completed: 5, failed: 0, uncertain: 0, refunded: 0 }] })
      .mockResolvedValueOnce({ rows: [] }) // recent orders
      .mockResolvedValueOnce({ rows: [{ total: 5, successful: 4, failed: 0, uncertain: 1, processing: 0, pending: 0 }] })
      .mockResolvedValueOnce({ rows: [] }) // recent prov failures
      .mockResolvedValueOnce({
        rows: [
          { currency: 'XD', status: 'completed', count: 4, total_amount: '150.0000' },
          { currency: 'KES', status: 'completed', count: 1, total_amount: '500.0000' },
        ],
      });

    panelConnectionModel.findAll.mockResolvedValue([
      {
        id: CONN_UUID,
        provider_key: 'pterodactyl',
        label: 'VPS 1',
        is_enabled: true,
        connection_status: 'connected',
        last_tested_at: '2026-11-21T00:00:00.000Z',
        last_error: null,
      },
    ]);

    const summaryRes = await request(app)
      .get('/api/admin/dashboard/summary')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);

    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.generated_at).toBeDefined();
    expect(summaryRes.body.data.customers.total).toBe(10);
    expect(summaryRes.body.data.transactions.by_currency).toHaveLength(2);

    panelResourceModel.findByConnectionId.mockResolvedValue({
      discovery_status: 'synced',
      last_synced_at: '2026-11-21T00:00:00.000Z',
      last_error: null,
    });

    const healthRes = await request(app)
      .get('/api/admin/monitoring/providers')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.pterodactyl_connections[0].health_state).toBe('connected');
    expect(JSON.stringify(healthRes.body)).not.toContain('api_key_encrypted');
  });

  it('reports system health safely when DB is up or unavailable without leaking secrets', async () => {
    db.testConnection.mockResolvedValue({ now: '2026-11-21T08:00:00.000Z' });
    const upRes = await request(app)
      .get('/api/admin/monitoring/health')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(upRes.status).toBe(200);
    expect(upRes.body.data.database.status).toBe('connected');
    expect(upRes.body.data.background_workers.configured).toBe(false);

    db.testConnection.mockRejectedValue(new Error('ECONNREFUSED postgres://secret'));
    const downRes = await request(app)
      .get('/api/admin/monitoring/health')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(downRes.status).toBe(200);
    expect(downRes.body.data.database.status).toBe('unavailable');
    expect(JSON.stringify(downRes.body)).not.toContain('postgres://secret');
  });

  it('supports filtered audit logs and keeps audit logs append-only', async () => {
    auditLogModel.listAuditLogs.mockResolvedValue([{ id: 'a1', action: 'CUSTOMER_ACCOUNT_SUSPENDED' }]);

    const res = await request(app)
      .get('/api/admin/audit-logs?action=CUSTOMER_ACCOUNT_SUSPENDED&limit=50')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(res.status).toBe(200);
    expect(auditLogModel.listAuditLogs).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CUSTOMER_ACCOUNT_SUSPENDED', limit: 50 })
    );

    const deleteAttempt = await request(app)
      .delete('/api/admin/audit-logs/a1')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(deleteAttempt.status).toBe(404);
  });
});

