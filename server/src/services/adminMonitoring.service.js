const { query, testConnection } = require('../config/db');
const { providerManager } = require('../providers/providerManager');
const panelConnectionModel = require('../models/panelConnection.model');
const panelResourceModel = require('../models/panelResource.model');
const { isProviderEnabled } = require('./providerAssignment.service');

/**
 * Compute platform-wide monitoring summary using efficient SQL aggregations.
 * Groups financial transaction totals strictly by currency (never mixes currencies).
 *
 * @returns {Promise<Object>}
 */
async function getDashboardSummary() {
  const [
    customerStats,
    recentCustomers,
    serverStats,
    serversByProvider,
    serversByStatus,
    recentServers,
    orderStats,
    recentOrders,
    provStats,
    recentProvFailures,
    txByCurrency,
    connections,
  ] = await Promise.all([
    query(`
      SELECT
        COUNT(*) FILTER (WHERE role = 'customer')::int AS total,
        COUNT(*) FILTER (WHERE role = 'customer' AND is_active = TRUE)::int AS active,
        COUNT(*) FILTER (WHERE role = 'customer' AND is_active = FALSE)::int AS suspended
      FROM users
    `),
    query(`
      SELECT id, username, email, is_active, created_at
      FROM users
      WHERE role = 'customer'
      ORDER BY created_at DESC
      LIMIT 5
    `),
    query('SELECT COUNT(*)::int AS total FROM panel_servers'),
    query(`
      SELECT provider_key, COUNT(*)::int AS count
      FROM panel_servers
      GROUP BY provider_key
    `),
    query(`
      SELECT status, COUNT(*)::int AS count
      FROM panel_servers
      GROUP BY status
    `),
    query(`
      SELECT id, user_id, server_name, provider_key, status, created_at
      FROM panel_servers
      ORDER BY created_at DESC
      LIMIT 5
    `),
    query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
        COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
        COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
        COUNT(*) FILTER (WHERE status = 'uncertain')::int AS uncertain,
        COUNT(*) FILTER (WHERE status = 'refunded')::int AS refunded
      FROM orders
    `),
    query(`
      SELECT id, user_id, service_type, provider_key, status, charged_xd, created_at
      FROM orders
      ORDER BY created_at DESC
      LIMIT 5
    `),
    query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status = 'successful')::int AS successful,
        COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
        COUNT(*) FILTER (WHERE status = 'uncertain')::int AS uncertain,
        COUNT(*) FILTER (WHERE status = 'processing')::int AS processing,
        COUNT(*) FILTER (WHERE status = 'pending')::int AS pending
      FROM provisioning_logs
    `),
    query(`
      SELECT id, order_id, provider_key, status, error_code, error_message, created_at
      FROM provisioning_logs
      WHERE status IN ('failed', 'uncertain')
      ORDER BY created_at DESC
      LIMIT 5
    `),
    query(`
      SELECT
        currency,
        status,
        COUNT(*)::int AS count,
        COALESCE(SUM(amount), 0)::text AS total_amount
      FROM transactions
      GROUP BY currency, status
      ORDER BY currency ASC, status ASC
    `),
    panelConnectionModel.findAll(),
  ]);

  const providers = providerManager.listProviders();

  return {
    generated_at: new Date().toISOString(),
    customers: {
      ...(customerStats.rows[0] || { total: 0, active: 0, suspended: 0 }),
      recent: recentCustomers.rows,
    },
    servers: {
      total: serverStats.rows[0]?.total || 0,
      by_provider: serversByProvider.rows,
      by_status: serversByStatus.rows,
      recent: recentServers.rows,
    },
    orders: {
      ...(orderStats.rows[0] || {
        total: 0,
        pending: 0,
        completed: 0,
        failed: 0,
        uncertain: 0,
        refunded: 0,
      }),
      awaiting_processing: orderStats.rows[0]?.pending || 0,
      recent: recentOrders.rows,
    },
    provisioning: {
      ...(provStats.rows[0] || {
        total: 0,
        successful: 0,
        failed: 0,
        uncertain: 0,
        processing: 0,
        pending: 0,
      }),
      recent_failures: recentProvFailures.rows,
    },
    providers: {
      registered_count: providers.length,
      connections_total: connections.length,
      connections_enabled: connections.filter((c) => c.is_enabled).length,
      connections_disabled: connections.filter((c) => !c.is_enabled).length,
    },
    transactions: {
      by_currency: txByCurrency.rows,
    },
  };
}

/**
 * Report stored provider and connection health without performing live HTTP checks
 * on every monitoring page load. Distinguishes disabled, unhealthy, untested, and connected states.
 */
async function getProviderHealthSummary() {
  const [providers, connections] = await Promise.all([
    providerManager.listProviders(),
    panelConnectionModel.findAll(),
  ]);

  const providerStatuses = await Promise.all(
    providers.map(async (p) => ({
      key: p.key,
      name: p.name,
      is_enabled: await isProviderEnabled(p.key),
      requires_connection_config: p.requires_connection_config,
    }))
  );

  const connectionHealth = await Promise.all(
    connections.map(async (conn) => {
      const resources = await panelResourceModel.findByConnectionId(conn.id);
      let healthState = 'untested';
      if (!conn.is_enabled) {
        healthState = 'disabled';
      } else if (conn.connection_status === 'connected') {
        healthState = 'connected';
      } else if (conn.connection_status === 'failed') {
        healthState = 'unhealthy';
      }

      return {
        connection_id: conn.id,
        provider_key: conn.provider_key,
        label: conn.label,
        is_enabled: conn.is_enabled,
        health_state: healthState,
        connection_status: conn.connection_status,
        last_tested_at: conn.last_tested_at,
        last_error: conn.last_error,
        discovery_status: resources?.discovery_status || 'pending',
        last_synced_at: resources?.last_synced_at || null,
        discovery_error: resources?.last_error || null,
      };
    })
  );

  return {
    generated_at: new Date().toISOString(),
    providers: providerStatuses,
    pterodactyl_connections: connectionHealth,
  };
}

/**
 * Provide safe system health diagnostics for administrators.
 * Never exposes environment variables, connection strings, or stack traces.
 */
async function getSystemHealth() {
  let dbStatus = 'connected';
  let dbTimestamp = null;

  try {
    const row = await testConnection();
    dbTimestamp = row?.now || null;
  } catch {
    dbStatus = 'unavailable';
  }

  return {
    generated_at: new Date().toISOString(),
    process: {
      status: 'up',
      uptime_seconds: Math.floor(process.uptime()),
      node_version: process.version,
    },
    database: {
      status: dbStatus,
      server_time: dbTimestamp,
    },
    provider_registry: {
      status: 'initialized',
      registered_providers: providerManager.listProviders().map((p) => p.key),
    },
    background_workers: {
      configured: false,
      note: 'No background job worker infrastructure is configured',
    },
  };
}

module.exports = {
  getDashboardSummary,
  getProviderHealthSummary,
  getSystemHealth,
};

