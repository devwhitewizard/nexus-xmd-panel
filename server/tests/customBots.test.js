const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_custom_bots_testing_1234';
process.env.BWM_API_KEY = 'test_bwm_api_key';
process.env.DATABASE_URL = 'postgresql://localhost:5432/test';
process.env.ENCRYPTION_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.CUSTOM_BOT_STORAGE_DIR = path.join(os.tmpdir(), `nexus-custom-bots-test-${process.pid}`);
process.env.CUSTOM_BOT_RUNTIME_ENABLED = 'false';
process.env.NYXTECHS_ENABLED = 'true';
process.env.NYXTECHS_API_KEY = 'test_nyxtechs_key';
process.env.NYXTECHS_CUSTOMER_PURCHASES_ENABLED = 'false';

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
  closePool: jest.fn(),
}));

jest.mock('../src/models/user.model', () => ({
  findById: jest.fn(),
}));

jest.mock('../src/models/auditLog.model', () => ({
  createAuditLog: jest.fn().mockResolvedValue({ id: 'audit-1' }),
}));

jest.mock('../src/models/customBot.model');
jest.mock('../src/models/customBotVersion.model');
jest.mock('../src/models/customBotDeployment.model');
jest.mock('../src/models/resellerPricing.model');
jest.mock('../src/models/order.model');
jest.mock('../src/models/transaction.model');
jest.mock('../src/services/nyxtechs/nyxtechs.client', () => ({
  getBotTemplates: jest.fn(),
  getBoostServices: jest.fn(),
  deployTemplate: jest.fn(),
  placeBoostOrder: jest.fn(),
}));

const db = require('../src/config/db');
const { env } = require('../src/config/env');
const userModel = require('../src/models/user.model');
const customBotModel = require('../src/models/customBot.model');
const versionModel = require('../src/models/customBotVersion.model');
const deploymentModel = require('../src/models/customBotDeployment.model');
const pricingModel = require('../src/models/resellerPricing.model');
const orderModel = require('../src/models/order.model');
const transactionModel = require('../src/models/transaction.model');
const { validateZipArchive } = require('../src/utils/zipValidator');
const { CustomBotRuntimeAdapter, setRuntimeAdapter, DisabledCustomBotRuntimeAdapter } = require('../src/services/customBots/runtimeAdapter');
const billingService = require('../src/services/pricing/resellerBilling.service');
const resellerCatalogueService = require('../src/services/pricing/resellerCatalogue.service');
const { createApp } = require('../src/app');

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_CUSTOMER_ID = '33333333-3333-4333-8333-333333333333';
const BOT_ID = '44444444-4444-4444-8444-444444444444';
const VERSION_ID = '55555555-5555-4555-8555-555555555555';
const DEPLOYMENT_ID = '66666666-6666-4666-8666-666666666666';
const ENTRY_ID = '77777777-7777-4777-8777-777777777777';

function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwt.secret, { expiresIn: '1h' });
}

/**
 * Build a minimal deterministic ZIP buffer (store method 0) for security unit tests.
 */
function buildTestZip(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.from(entry.content || '', 'utf8');
    const uncompressedSize = entry.uncompressedSize ?? dataBuf.length;
    const compressedSize = entry.compressedSize ?? dataBuf.length;
    const flags = entry.flags ?? 0;
    const externalAttrs = entry.externalAttrs ?? 0;
    const versionMadeBy = entry.versionMadeBy ?? (3 << 8); // Unix

    const local = Buffer.alloc(30 + nameBuf.length + dataBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(compressedSize, 18);
    local.writeUInt32LE(uncompressedSize, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    dataBuf.copy(local, 30 + nameBuf.length);
    localChunks.push(local);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(versionMadeBy, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(compressedSize, 20);
    central.writeUInt32LE(uncompressedSize, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(externalAttrs, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralChunks.push(central);

    offset += local.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

describe('Custom Bot Hosting, Source Uploads, Runtime & Reseller Pricing', () => {
  let app;
  let adminToken;
  let customerToken;

  beforeAll(() => {
    app = createApp();
    adminToken = signToken({ id: ADMIN_ID, role: 'admin' });
    customerToken = signToken({ id: CUSTOMER_ID, role: 'customer' });
  });

  afterAll(() => {
    fs.rmSync(env.customBots.storageDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    env.customBots.runtimeEnabled = false;
    env.nyxtechs.customerPurchasesEnabled = false;
    setRuntimeAdapter(new DisabledCustomBotRuntimeAdapter());

    userModel.findById.mockImplementation(async (id) => {
      if (id === ADMIN_ID) return { id: ADMIN_ID, role: 'admin', is_active: true, wallet_balance: '1000.0000' };
      if (id === CUSTOMER_ID) return { id: CUSTOMER_ID, role: 'customer', is_active: true, wallet_balance: '500.0000' };
      if (id === OTHER_CUSTOMER_ID) return { id: OTHER_CUSTOMER_ID, role: 'customer', is_active: true, wallet_balance: '500.0000' };
      return null;
    });
  });

  describe('1. ZIP Upload Security & Validation', () => {
    it('validates a clean ZIP archive, verifies entry point, and computes SHA-256', () => {
      const zip = buildTestZip([
        { name: 'index.js', content: 'console.log("hello");' },
        { name: 'package.json', content: '{"name":"bot"}' },
      ]);
      const result = validateZipArchive(zip, { entryPoint: 'index.js' });
      expect(result.fileCount).toBe(2);
      expect(result.entryPointVerified).toBe(true);
      expect(result.sha256Checksum).toHaveLength(64);
    });

    it('rejects path traversal entries (../evil.js)', () => {
      const zip = buildTestZip([{ name: '../evil.js', content: 'bad' }]);
      expect(() => validateZipArchive(zip)).toThrow(/path traversal/i);
    });

    it('rejects Unix symlinks inside ZIP archives', () => {
      const zip = buildTestZip([
        { name: 'link.js', content: '/etc/passwd', externalAttrs: (0o120777 << 16) >>> 0 },
      ]);
      expect(() => validateZipArchive(zip)).toThrow(/Symbolic links are not allowed/i);
    });

    it('rejects oversized archives and archive bombs', () => {
      const zip = buildTestZip([{ name: 'index.js', content: 'a'.repeat(100) }]);
      expect(() => validateZipArchive(zip, { maxUploadBytes: 50 })).toThrow(/exceeds maximum upload size/i);

      const bombZip = buildTestZip([
        { name: 'bomb.txt', content: 'x', compressedSize: 100, uncompressedSize: 20 * 1024 * 1024 },
      ]);
      expect(() => validateZipArchive(bombZip, { maxUncompressedBytes: 50 * 1024 * 1024 })).toThrow(/compression ratio/i);
    });

    it('rejects archives missing the configured entry point', () => {
      const zip = buildTestZip([{ name: 'other.js', content: 'ok' }]);
      expect(() => validateZipArchive(zip, { entryPoint: 'index.js' })).toThrow(/entry point/i);
    });
  });

  describe('2. Catalogue CRUD, Authorization & Customer Visibility', () => {
    it('blocks non-admin access to admin custom-bot endpoints', async () => {
      const res = await request(app)
        .post('/api/custom-bots/admin')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ name: 'My Bot', sellingPrice: 100 });
      expect(res.status).toBe(403);
    });

    it('creates a draft bot and uploads an immutable ZIP version to private storage', async () => {
      customBotModel.findBySlug.mockResolvedValue(null);
      customBotModel.createBot.mockResolvedValue({
        id: BOT_ID,
        name: 'Alpha Bot',
        slug: 'alpha-bot',
        status: 'draft',
        runtime_type: 'nodejs',
        runtime_version: '20',
        entry_point: 'index.js',
        selling_price: '250.0000',
        currency: 'KES',
      });

      const createRes = await request(app)
        .post('/api/custom-bots/admin')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Alpha Bot', sellingPrice: 250, currency: 'KES' });
      expect(createRes.status).toBe(201);
      expect(createRes.body.data.bot.status).toBe('draft');

      customBotModel.findById.mockResolvedValue({
        id: BOT_ID,
        status: 'draft',
        runtime_type: 'nodejs',
        runtime_version: '20',
        entry_point: 'index.js',
      });
      versionModel.getNextVersionNumber.mockResolvedValue(1);
      versionModel.findByBotId.mockResolvedValue([]);
      versionModel.createVersion.mockImplementation(async (data) => ({
        id: VERSION_ID,
        bot_id: data.botId,
        version_number: data.versionNumber,
        version_label: data.versionLabel,
        status: 'draft',
        runtime_type: data.runtimeType,
        runtime_version: data.runtimeVersion,
        entry_point: data.entryPoint,
        archive_format: 'zip',
        original_filename: data.originalFilename,
        storage_key: data.storageKey,
        file_size_bytes: data.fileSizeBytes,
        uncompressed_size_bytes: data.uncompressedSizeBytes,
        file_count: data.fileCount,
        sha256_checksum: data.sha256Checksum,
        manifest_summary: data.manifestSummary,
        selling_price_override: null,
        currency_override: null,
        uploaded_by: data.uploadedBy,
        created_at: new Date().toISOString(),
      }));

      const zip = buildTestZip([{ name: 'index.js', content: 'console.log(1);' }]);
      const uploadRes = await request(app)
        .post(`/api/custom-bots/admin/${BOT_ID}/versions`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          originalFilename: 'alpha-v1.zip',
          versionLabel: '1.0.0',
          archiveBase64: zip.toString('base64'),
        });

      expect(uploadRes.status).toBe(201);
      expect(uploadRes.body.data.version.version_number).toBe(1);
      expect(uploadRes.body.data.version.sha256_checksum).toHaveLength(64);
    });

    it('returns only published bots to customers and hides internal fields', async () => {
      customBotModel.findPublishedPublic.mockResolvedValue([
        {
          id: BOT_ID,
          name: 'Alpha Bot',
          slug: 'alpha-bot',
          description: 'Public bot',
          category: 'general',
          icon_url: null,
          status: 'published',
          is_available: true,
          runtime_type: 'nodejs',
          runtime_version: '20',
          entry_point: 'index.js',
          current_version_id: VERSION_ID,
          current_version_number: 1,
          current_version_label: '1.0.0',
          min_cpu_millicores: 250,
          min_memory_mb: 256,
          min_storage_mb: 512,
          selling_price: '250.0000',
          selling_price_override: null,
          currency: 'KES',
          currency_override: null,
          internal_cost_estimate: '50.0000',
          published_at: new Date().toISOString(),
        },
      ]);

      const res = await request(app)
        .get('/api/custom-bots')
        .set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.bots).toHaveLength(1);
      expect(res.body.data.bots[0].internal_cost_estimate).toBeUndefined();
      expect(res.body.data.bots[0].deployment_available).toBe(false);
    });
  });

  describe('3. Runtime Unavailable & Customer Deployment Ownership', () => {
    it('returns 503 CUSTOM_BOT_RUNTIME_UNAVAILABLE without charging wallet when runtime is disabled', async () => {
      const res = await request(app)
        .post(`/api/custom-bots/${BOT_ID}/deploy`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({});

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('CUSTOM_BOT_RUNTIME_UNAVAILABLE');
      expect(db.withTransaction).not.toHaveBeenCalled();
    });

    it('enforces customer ownership on deployment lookups (404 for another user)', async () => {
      deploymentModel.findByIdAndUserId.mockResolvedValue(null);
      const res = await request(app)
        .get(`/api/custom-bots/deployments/${DEPLOYMENT_ID}`)
        .set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(404);
      expect(deploymentModel.findByIdAndUserId).toHaveBeenCalledWith(DEPLOYMENT_ID, CUSTOMER_ID);
    });

    it('charges atomically and refunds on definite runtime failure when a verified runtime is enabled', async () => {
      env.customBots.runtimeEnabled = true;
      class FailingRuntime extends CustomBotRuntimeAdapter {
        constructor() {
          super({ key: 'docker-isolated', name: 'Docker', capabilities: { deploy: true } });
        }
        isAvailable() { return true; }
        async deploy() { throw new Error('Container pull failed'); }
      }
      setRuntimeAdapter(new FailingRuntime());

      customBotModel.findPublishedByIdPublic.mockResolvedValue({
        id: BOT_ID,
        name: 'Alpha Bot',
        current_version_id: VERSION_ID,
        min_cpu_millicores: 250,
        min_memory_mb: 256,
        min_storage_mb: 512,
        selling_price: '200.0000',
        currency: 'KES',
        internal_cost_estimate: '20.0000',
      });
      versionModel.findById.mockResolvedValue({
        id: VERSION_ID,
        bot_id: BOT_ID,
        version_number: 1,
        version_label: '1.0.0',
        status: 'published',
        selling_price_override: null,
        currency_override: null,
      });

      const txQueries = [];
      db.withTransaction.mockImplementation(async (cb) => {
        const client = {
          query: jest.fn(async (sql) => {
            txQueries.push(sql);
            if (sql.includes('FROM orders') && sql.includes('idempotency_key')) return { rows: [] };
            if (sql.includes('FROM orders WHERE id')) return { rows: [{ id: 'order-1', user_id: CUSTOMER_ID, status: 'failed', charged_xd: '200.0000', currency: 'KES', pricing_snapshot: { customer_selling_price: 200, customer_currency: 'KES' } }] };
            if (sql.includes('FROM users')) return { rows: [{ id: CUSTOMER_ID, wallet_balance: '500.0000', is_active: true }] };
            if (sql.includes('INSERT INTO orders')) return { rows: [{ id: 'order-1', user_id: CUSTOMER_ID, status: 'pending' }] };
            if (sql.includes('INSERT INTO custom_bot_deployments')) return { rows: [{ id: DEPLOYMENT_ID, status: 'processing' }] };
            if (sql.includes('UPDATE orders SET status')) return { rows: [{ id: 'order-1', status: 'refunded' }] };
            return { rows: [] };
          }),
        };
        return cb(client);
      });
      orderModel.updateOrder.mockResolvedValue({ id: 'order-1', status: 'failed' });
      deploymentModel.updateStatus.mockResolvedValue({ id: DEPLOYMENT_ID, status: 'failed' });

      const res = await request(app)
        .post(`/api/custom-bots/${BOT_ID}/deploy`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ idempotencyKey: 'deploy-key-1' });

      expect(res.status).toBe(500);
      expect(txQueries.some((q) => q.includes("status = 'refunded'"))).toBe(true);
    });
  });

  describe('4. Currency Conversion, Pricing Snapshots & Reseller Catalogues', () => {
    it('rejects currency conversion when no explicit exchange rate is configured', async () => {
      pricingModel.findExchangeRate.mockResolvedValue(null);
      await expect(
        billingService.convertWithConfiguredRate({ amount: 10, fromCurrency: 'TX', toCurrency: 'KES' })
      ).rejects.toMatchObject({ code: 'EXCHANGE_RATE_NOT_CONFIGURED', statusCode: 503 });
    });

    it('calculates boost markup pricing using explicitly configured TX->KES rate', async () => {
      pricingModel.findExchangeRate.mockResolvedValue({
        from_currency: 'TX',
        to_currency: 'KES',
        rate: '15.0000',
        source: 'admin_manual',
      });

      const snapshot = await resellerCatalogueService.quoteBoostEntry(
        {
          id: ENTRY_ID,
          upstream_service_id: 'svc-1',
          pricing_mode: 'markup_percent',
          markup_percent: '20.0000',
          currency: 'KES',
          min_quantity: 100,
          max_quantity: 10000,
        },
        1000,
        [{ id: 'svc-1', rate: 2, currency: 'TX' }]
      );

      // 2 TX * 15 KES/TX = 30 KES wholesale; +20% markup = 36 KES customer price; margin = 6 KES
      expect(snapshot.wholesale_cost).toBe(2);
      expect(snapshot.wholesale_currency).toBe('TX');
      expect(snapshot.customer_selling_price).toBe(36);
      expect(snapshot.customer_currency).toBe('KES');
      expect(snapshot.estimated_margin).toBe(6);
      expect(snapshot.exchange_rate.rate).toBe(15);
    });

    it('hides upstream_template_id on public reseller template catalogue and keeps purchases gated', async () => {
      pricingModel.listTemplatesPublic.mockResolvedValue([
        {
          id: ENTRY_ID,
          name: 'Starter WhatsApp Bot',
          slug: 'starter-whatsapp-bot',
          description: 'Managed bot',
          category: 'bot-template',
          selling_price: '350.0000',
          currency: 'KES',
          is_enabled: true,
        },
      ]);

      const listRes = await request(app)
        .get('/api/reseller/templates')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.templates[0].upstream_template_id).toBeUndefined();

      const buyRes = await request(app)
        .post(`/api/reseller/templates/${ENTRY_ID}/purchase`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ botName: 'mybot', sessionVar: 'sec', months: 1 });
      expect(buyRes.status).toBe(503);
      expect(buyRes.body.error.code).toBe('NYXTECHS_BILLING_POLICY_REQUIRED');
    });

    it('prevents duplicate purchases via idempotency and rejects insufficient wallet balance', async () => {
      db.withTransaction.mockImplementationOnce(async (cb) => {
        const client = {
          query: jest.fn(async (sql) => {
            if (sql.includes('FROM orders')) {
              return { rows: [{ id: 'existing-order', status: 'completed' }] };
            }
            return { rows: [] };
          }),
        };
        return cb(client);
      });

      const replay = await billingService.chargeCustomerWalletAtomically({
        userId: CUSTOMER_ID,
        amount: 100,
        currency: 'KES',
        idempotencyKey: 'dup-key',
        serviceType: 'custom_bot_deploy',
        providerKey: 'docker',
        pricingSnapshot: { customer_selling_price: 100, customer_currency: 'KES' },
      });
      expect(replay.created).toBe(false);
      expect(replay.order.id).toBe('existing-order');

      db.withTransaction.mockImplementationOnce(async (cb) => {
        const client = {
          query: jest.fn(async (sql) => {
            if (sql.includes('FROM orders')) return { rows: [] };
            if (sql.includes('FROM users')) return { rows: [{ id: CUSTOMER_ID, wallet_balance: '10.0000', is_active: true }] };
            return { rows: [] };
          }),
        };
        return cb(client);
      });

      await expect(
        billingService.chargeCustomerWalletAtomically({
          userId: CUSTOMER_ID,
          amount: 100,
          currency: 'KES',
          idempotencyKey: 'low-balance-key',
          serviceType: 'custom_bot_deploy',
          providerKey: 'docker',
          pricingSnapshot: { customer_selling_price: 100, customer_currency: 'KES' },
        })
      ).rejects.toMatchObject({ code: 'INSUFFICIENT_WALLET_BALANCE', statusCode: 402 });
    });
  });
});
