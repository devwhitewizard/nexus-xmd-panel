-- Nexus XMD Reseller Platform - Supabase PostgreSQL Schema
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users (Customers & Admins)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL UNIQUE,
  username VARCHAR(64) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  -- Separate customer platform wallet (distinct from BWM reseller XD wallet)
  wallet_balance NUMERIC(14, 4) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);

-- 2. Bots (Ownership layer mapping platform customers to BWM bots)
CREATE TABLE IF NOT EXISTS bots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  bwm_bot_id VARCHAR(128) NOT NULL UNIQUE,
  app_name VARCHAR(64) NOT NULL UNIQUE,
  custom_name VARCHAR(128),
  template_id UUID,
  status VARCHAR(40) NOT NULL DEFAULT 'unknown',
  deployed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  bwm_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bots_user_id ON bots (user_id);
CREATE INDEX IF NOT EXISTS idx_bots_bwm_bot_id ON bots (bwm_bot_id);
CREATE INDEX IF NOT EXISTS idx_bots_status ON bots (status);
CREATE INDEX IF NOT EXISTS idx_bots_deleted_at ON bots (deleted_at);

-- 3. Orders (Service purchases & lifecycle operations)
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  bot_id UUID REFERENCES bots(id) ON DELETE SET NULL,
  service_type VARCHAR(50) NOT NULL,
  bwm_order_ref VARCHAR(128),
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'completed', 'failed', 'uncertain', 'refunded')
  ),
  days INTEGER,
  charged_xd NUMERIC(14, 4),
  balance_after NUMERIC(14, 4),
  request_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  bwm_response JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders (user_id);
CREATE INDEX IF NOT EXISTS idx_orders_bot_id ON orders (bot_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC);

-- 4. Transactions (Reconciliation ledger separating BWM XD & customer wallets)
CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  ledger_type VARCHAR(30) NOT NULL CHECK (ledger_type IN ('bwm_xd', 'customer_wallet')),
  direction VARCHAR(10) NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount NUMERIC(14, 4) NOT NULL DEFAULT 0,
  currency VARCHAR(16) NOT NULL DEFAULT 'XD',
  balance_after NUMERIC(14, 4),
  bwm_reference VARCHAR(128),
  status VARCHAR(30) NOT NULL DEFAULT 'completed' CHECK (
    status IN ('completed', 'uncertain', 'refunded', 'failed')
  ),
  description TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON transactions (user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_order_id ON transactions (order_id);
CREATE INDEX IF NOT EXISTS idx_transactions_ledger_type ON transactions (ledger_type);
CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions (created_at DESC);

-- 5. Platform Settings
CREATE TABLE IF NOT EXISTS platform_settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  description TEXT,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  resource_type VARCHAR(60) NOT NULL,
  resource_id VARCHAR(128),
  ip_address VARCHAR(64),
  user_agent TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'success',
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs (user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);

-- 7. Panel Servers (Provisioned panel server ownership & records)
CREATE TABLE IF NOT EXISTS panel_servers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  bwm_panel_id VARCHAR(128),
  plan_id VARCHAR(64) NOT NULL,
  plan_name VARCHAR(128),
  panel_url TEXT,
  username VARCHAR(128) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'active',
  bwm_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_panel_servers_user_id ON panel_servers (user_id);
CREATE INDEX IF NOT EXISTS idx_panel_servers_created_at ON panel_servers (created_at DESC);

-- 8. Panel Connections (Dynamic Pterodactyl installations only; BWM XMD stays in server .env)
CREATE TABLE IF NOT EXISTS panel_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key VARCHAR(40) NOT NULL DEFAULT 'pterodactyl' CHECK (provider_key = 'pterodactyl'),
  label VARCHAR(120) NOT NULL UNIQUE,
  panel_url TEXT NOT NULL,
  api_key_encrypted TEXT NOT NULL,
  description TEXT,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  connection_status VARCHAR(30) NOT NULL DEFAULT 'untested' CHECK (
    connection_status IN ('untested', 'connected', 'failed')
  ),
  last_tested_at TIMESTAMPTZ,
  last_error TEXT,
  default_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_panel_connections_enabled ON panel_connections (is_enabled);
CREATE INDEX IF NOT EXISTS idx_panel_connections_status ON panel_connections (connection_status);

ALTER TABLE panel_servers
  ADD COLUMN IF NOT EXISTS connection_id UUID REFERENCES panel_connections(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_panel_servers_connection_id ON panel_servers (connection_id);

-- 9. Panel Resources (Cached discovered resources & manual overrides per Pterodactyl connection)
CREATE TABLE IF NOT EXISTS panel_resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id UUID NOT NULL UNIQUE REFERENCES panel_connections(id) ON DELETE CASCADE,
  discovered_nests JSONB NOT NULL DEFAULT '[]'::jsonb,
  discovered_eggs JSONB NOT NULL DEFAULT '[]'::jsonb,
  discovered_locations JSONB NOT NULL DEFAULT '[]'::jsonb,
  discovered_nodes JSONB NOT NULL DEFAULT '[]'::jsonb,
  discovered_allocations JSONB NOT NULL DEFAULT '[]'::jsonb,
  manual_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  discovery_status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (
    discovery_status IN ('pending', 'synced', 'failed')
  ),
  last_synced_at TIMESTAMPTZ,
  last_attempted_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_panel_resources_connection_id ON panel_resources (connection_id);
CREATE INDEX IF NOT EXISTS idx_panel_resources_status ON panel_resources (discovery_status);

-- 10. Server Packages (Admin-configured packages for Pterodactyl & BWM XMD)
CREATE TABLE IF NOT EXISTS server_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL UNIQUE,
  description TEXT,
  price NUMERIC(14, 4) NOT NULL CHECK (price >= 0),
  currency VARCHAR(16) NOT NULL DEFAULT 'XD',
  provider_key VARCHAR(40) NOT NULL CHECK (provider_key IN ('pterodactyl', 'bwm-xmd')),
  connection_id UUID REFERENCES panel_connections(id) ON DELETE RESTRICT,
  bwm_plan_id VARCHAR(64),
  memory_mb INTEGER NOT NULL DEFAULT 512 CHECK (memory_mb >= 0),
  disk_mb INTEGER NOT NULL DEFAULT 1024 CHECK (disk_mb >= 0),
  cpu_percent INTEGER NOT NULL DEFAULT 100 CHECK (cpu_percent >= 0),
  swap_mb INTEGER NOT NULL DEFAULT 0 CHECK (swap_mb >= 0),
  io_weight INTEGER NOT NULL DEFAULT 500 CHECK (io_weight >= 10 AND io_weight <= 1000),
  database_limit INTEGER NOT NULL DEFAULT 0 CHECK (database_limit >= 0),
  backup_limit INTEGER NOT NULL DEFAULT 0 CHECK (backup_limit >= 0),
  allocation_limit INTEGER NOT NULL DEFAULT 1 CHECK (allocation_limit >= 1),
  nest_id INTEGER,
  egg_id INTEGER,
  location_id INTEGER,
  node_id INTEGER,
  allocation_id INTEGER,
  egg_environment JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_pterodactyl_package_connection CHECK (
    (provider_key = 'pterodactyl' AND connection_id IS NOT NULL) OR
    (provider_key = 'bwm-xmd' AND connection_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_server_packages_provider ON server_packages (provider_key);
CREATE INDEX IF NOT EXISTS idx_server_packages_enabled ON server_packages (is_enabled);
CREATE INDEX IF NOT EXISTS idx_server_packages_connection ON server_packages (connection_id);

ALTER TABLE panel_servers
  ADD COLUMN IF NOT EXISTS package_id UUID REFERENCES server_packages(id) ON DELETE RESTRICT;

ALTER TABLE panel_servers
  ADD COLUMN IF NOT EXISTS provider_key VARCHAR(40) NOT NULL DEFAULT 'bwm-xmd';

ALTER TABLE panel_servers
  ADD COLUMN IF NOT EXISTS external_server_id VARCHAR(128);

ALTER TABLE panel_servers
  ADD COLUMN IF NOT EXISTS provider_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE panel_servers
  ADD COLUMN IF NOT EXISTS server_name VARCHAR(128);

CREATE INDEX IF NOT EXISTS idx_panel_servers_provider_key ON panel_servers (provider_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_panel_servers_unique_order ON panel_servers (order_id) WHERE order_id IS NOT NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS package_id UUID REFERENCES server_packages(id) ON DELETE RESTRICT;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS provider_key VARCHAR(40);

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS connection_id UUID REFERENCES panel_connections(id) ON DELETE RESTRICT;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS provider_assignment_snapshot JSONB;

CREATE INDEX IF NOT EXISTS idx_orders_provider_key ON orders (provider_key);
CREATE INDEX IF NOT EXISTS idx_orders_connection_id ON orders (connection_id);

-- 11. Provisioning Logs (Database-backed idempotency & state machine for server provisioning)
CREATE TABLE IF NOT EXISTS provisioning_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  server_id UUID REFERENCES panel_servers(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider_key VARCHAR(40) NOT NULL CHECK (provider_key IN ('pterodactyl', 'bwm-xmd')),
  connection_id UUID REFERENCES panel_connections(id) ON DELETE RESTRICT,
  idempotency_key VARCHAR(160) NOT NULL UNIQUE,
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'processing', 'successful', 'failed', 'uncertain')
  ),
  provider_request_id VARCHAR(128),
  external_server_id VARCHAR(128),
  request_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  response_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_code VARCHAR(80),
  error_message TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_provisioning_logs_order_id ON provisioning_logs (order_id);
CREATE INDEX IF NOT EXISTS idx_provisioning_logs_user_id ON provisioning_logs (user_id);
CREATE INDEX IF NOT EXISTS idx_provisioning_logs_status ON provisioning_logs (status);
-- Enforces at DB level that an order cannot have concurrent/duplicate active or successful provisioning
CREATE UNIQUE INDEX IF NOT EXISTS idx_provisioning_active_order
  ON provisioning_logs (order_id)
  WHERE status IN ('pending', 'processing', 'successful', 'uncertain');

-- 12. Extend orders & transactions for multi-currency pricing snapshots & NyxTechs TX accounting
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS pricing_snapshot JSONB;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS currency VARCHAR(16) DEFAULT 'XD';

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_ledger_type_check;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_ledger_type_check
  CHECK (ledger_type IN ('bwm_xd', 'nyxtechs_tx', 'customer_wallet'));

-- 13. Custom Bots Catalogue
CREATE TABLE IF NOT EXISTS custom_bots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(120) NOT NULL UNIQUE,
  description TEXT,
  category VARCHAR(80) NOT NULL DEFAULT 'general',
  icon_url TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'published', 'disabled', 'archived')
  ),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  runtime_type VARCHAR(40) NOT NULL DEFAULT 'nodejs',
  runtime_version VARCHAR(40) NOT NULL DEFAULT '20',
  entry_point VARCHAR(255) NOT NULL DEFAULT 'index.js',
  current_version_id UUID,
  min_cpu_millicores INTEGER NOT NULL DEFAULT 250 CHECK (min_cpu_millicores >= 50),
  min_memory_mb INTEGER NOT NULL DEFAULT 256 CHECK (min_memory_mb >= 64),
  min_storage_mb INTEGER NOT NULL DEFAULT 512 CHECK (min_storage_mb >= 64),
  selling_price NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  currency VARCHAR(16) NOT NULL DEFAULT 'KES',
  internal_cost_estimate NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (internal_cost_estimate >= 0),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_custom_bots_status ON custom_bots (status);
CREATE INDEX IF NOT EXISTS idx_custom_bots_category ON custom_bots (category);

-- 14. Custom Bot Versions (Immutable source archive metadata & SHA-256 checksums)
CREATE TABLE IF NOT EXISTS custom_bot_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id UUID NOT NULL REFERENCES custom_bots(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  version_label VARCHAR(40) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'published', 'archived')
  ),
  runtime_type VARCHAR(40) NOT NULL,
  runtime_version VARCHAR(40) NOT NULL,
  entry_point VARCHAR(255) NOT NULL,
  archive_format VARCHAR(20) NOT NULL DEFAULT 'zip' CHECK (archive_format IN ('zip')),
  original_filename VARCHAR(255) NOT NULL,
  storage_key VARCHAR(255) NOT NULL UNIQUE,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  uncompressed_size_bytes BIGINT NOT NULL CHECK (uncompressed_size_bytes >= 0),
  file_count INTEGER NOT NULL CHECK (file_count >= 1),
  sha256_checksum VARCHAR(64) NOT NULL,
  manifest_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  selling_price_override NUMERIC(14, 4) CHECK (selling_price_override IS NULL OR selling_price_override >= 0),
  currency_override VARCHAR(16),
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bot_id, version_number),
  UNIQUE (bot_id, version_label)
);

CREATE INDEX IF NOT EXISTS idx_custom_bot_versions_bot_id ON custom_bot_versions (bot_id);
CREATE INDEX IF NOT EXISTS idx_custom_bot_versions_status ON custom_bot_versions (status);

-- 15. Custom Bot Deployments (Customer-owned deployments linked to immutable version & pricing)
CREATE TABLE IF NOT EXISTS custom_bot_deployments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  order_id UUID REFERENCES orders(id) ON DELETE RESTRICT,
  bot_id UUID NOT NULL REFERENCES custom_bots(id) ON DELETE RESTRICT,
  version_id UUID NOT NULL REFERENCES custom_bot_versions(id) ON DELETE RESTRICT,
  runtime_key VARCHAR(40) NOT NULL,
  external_runtime_id VARCHAR(160),
  idempotency_key VARCHAR(160) NOT NULL UNIQUE,
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'processing', 'successful', 'failed', 'uncertain', 'stopped')
  ),
  pricing_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  runtime_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_code VARCHAR(80),
  error_message TEXT,
  last_status_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_custom_bot_deployments_user_id ON custom_bot_deployments (user_id);
CREATE INDEX IF NOT EXISTS idx_custom_bot_deployments_bot_id ON custom_bot_deployments (bot_id);
CREATE INDEX IF NOT EXISTS idx_custom_bot_deployments_status ON custom_bot_deployments (status);

-- 16. Reseller Exchange Rates (Explicitly configured conversion rates, never assumed)
CREATE TABLE IF NOT EXISTS reseller_exchange_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_currency VARCHAR(16) NOT NULL,
  to_currency VARCHAR(16) NOT NULL,
  rate NUMERIC(18, 8) NOT NULL CHECK (rate > 0),
  source VARCHAR(120) NOT NULL DEFAULT 'admin_manual',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (from_currency, to_currency)
);

-- 17. NyxTechs Template Reseller Catalogue
CREATE TABLE IF NOT EXISTS nyxtechs_template_catalogue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upstream_template_id VARCHAR(128) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(120) NOT NULL UNIQUE,
  description TEXT,
  category VARCHAR(80) NOT NULL DEFAULT 'bot-template',
  icon_url TEXT,
  selling_price NUMERIC(14, 4) NOT NULL CHECK (selling_price >= 0),
  currency VARCHAR(16) NOT NULL DEFAULT 'KES',
  wholesale_tx_cost NUMERIC(14, 4) CHECK (wholesale_tx_cost IS NULL OR wholesale_tx_cost >= 0),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_nyxtechs_template_catalogue_enabled ON nyxtechs_template_catalogue (is_enabled);

-- 18. NyxTechs Boost Reseller Catalogue
CREATE TABLE IF NOT EXISTS nyxtechs_boost_catalogue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upstream_service_id VARCHAR(128) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  slug VARCHAR(160) NOT NULL UNIQUE,
  description TEXT,
  category VARCHAR(80) NOT NULL DEFAULT 'social-boost',
  pricing_mode VARCHAR(20) NOT NULL DEFAULT 'fixed' CHECK (pricing_mode IN ('fixed', 'markup_percent')),
  selling_price_per_1000 NUMERIC(14, 4) CHECK (selling_price_per_1000 IS NULL OR selling_price_per_1000 >= 0),
  markup_percent NUMERIC(8, 4) CHECK (markup_percent IS NULL OR markup_percent >= 0),
  currency VARCHAR(16) NOT NULL DEFAULT 'KES',
  min_quantity INTEGER NOT NULL DEFAULT 10 CHECK (min_quantity >= 1),
  max_quantity INTEGER NOT NULL DEFAULT 100000 CHECK (max_quantity >= min_quantity),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_nyxtechs_boost_catalogue_enabled ON nyxtechs_boost_catalogue (is_enabled);


