const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseBoolean = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return String(value).toLowerCase() === 'true';
};

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test',
  port: parsePositiveInt(process.env.PORT, 5000),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  requestSizeLimit: process.env.REQUEST_SIZE_LIMIT || '1mb',

  db: {
    connectionString: process.env.DATABASE_URL || '',
    ssl: parseBoolean(process.env.DB_SSL, true),
    sslRejectUnauthorized: parseBoolean(process.env.DB_SSL_REJECT_UNAUTHORIZED, false),
    poolMax: parsePositiveInt(process.env.DB_POOL_MAX, 10),
  },

  jwt: {
    secret: process.env.JWT_SECRET || '',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },

  encryption: {
    masterKey: process.env.ENCRYPTION_MASTER_KEY || '',
  },

  bwm: {
    baseUrl: (process.env.BWM_API_BASE_URL || 'https://pro.bwmxmd.co.ke/api/v1').replace(/\/+$/, ''),
    apiKey: process.env.BWM_API_KEY || '',
    timeoutMs: parsePositiveInt(process.env.BWM_API_TIMEOUT_MS, 15000),
  },

  nyxtechs: {
    enabled: parseBoolean(process.env.NYXTECHS_ENABLED, false),
    customerPurchasesEnabled: parseBoolean(process.env.NYXTECHS_CUSTOMER_PURCHASES_ENABLED, false),
    baseUrl: (process.env.NYXTECHS_BASE_URL || 'https://hosting.nyxtechs.net/api/v1').replace(/\/+$/, ''),
    apiKey: process.env.NYXTECHS_API_KEY || '',
    timeoutMs: parsePositiveInt(process.env.NYXTECHS_TIMEOUT_MS, 15000),
  },

  customBots: {
    storageDir: process.env.CUSTOM_BOT_STORAGE_DIR
      ? path.resolve(process.env.CUSTOM_BOT_STORAGE_DIR)
      : path.resolve(__dirname, '../../storage/custom-bots'),
    maxUploadBytes: parsePositiveInt(process.env.CUSTOM_BOT_MAX_UPLOAD_BYTES, 10 * 1024 * 1024),
    maxUncompressedBytes: parsePositiveInt(process.env.CUSTOM_BOT_MAX_UNCOMPRESSED_BYTES, 50 * 1024 * 1024),
    maxFiles: parsePositiveInt(process.env.CUSTOM_BOT_MAX_FILES, 500),
    runtimeEnabled: parseBoolean(process.env.CUSTOM_BOT_RUNTIME_ENABLED, false),
    runtimeKey: process.env.CUSTOM_BOT_RUNTIME_KEY || 'disabled',
  },

  rateLimit: {
    windowMs: parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    max: parsePositiveInt(process.env.RATE_LIMIT_MAX, 100),
    authMax: parsePositiveInt(process.env.AUTH_RATE_LIMIT_MAX, 20),
  },
};

function validateRequiredEnv() {
  const missing = [];
  if (!env.jwt.secret || env.jwt.secret.length < 16) {
    missing.push('JWT_SECRET (min 16 chars)');
  }
  if (!env.bwm.apiKey) {
    missing.push('BWM_API_KEY');
  }
  if (!env.db.connectionString) {
    missing.push('DATABASE_URL');
  }
  if (!env.encryption.masterKey) {
    missing.push('ENCRYPTION_MASTER_KEY');
  } else {
    const trimmed = env.encryption.masterKey.trim();
    const isValidHex = /^[0-9a-fA-F]{64}$/.test(trimmed);
    const isValidBase64 = Buffer.from(trimmed, 'base64').length === 32;
    if (!isValidHex && !isValidBase64) {
      missing.push('ENCRYPTION_MASTER_KEY (must be 64 hex chars or 32-byte base64)');
    }
  }
  if (env.nyxtechs.enabled) {
    if (!env.nyxtechs.apiKey) {
      missing.push('NYXTECHS_API_KEY (required when NYXTECHS_ENABLED=true)');
    }
    if (!env.nyxtechs.baseUrl.startsWith('https://')) {
      missing.push('NYXTECHS_BASE_URL (must use https://)');
    }
  }
  if (missing.length > 0 && env.isProduction) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  return missing;
}

module.exports = {
  env,
  validateRequiredEnv,
};

