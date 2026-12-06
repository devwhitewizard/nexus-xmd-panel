const { query } = require('../config/db');
const userModel = require('../models/user.model');
const orderModel = require('../models/order.model');
const transactionModel = require('../models/transaction.model');
const panelServerModel = require('../models/panelServer.model');
const panelConnectionModel = require('../models/panelConnection.model');
const serverPackageModel = require('../models/serverPackage.model');
const provisioningModel = require('../models/provisioning.model');
const auditLogModel = require('../models/auditLog.model');
const serverManagementService = require('./serverManagement.service');
const {
  BadRequestError,
  ConflictError,
  NotFoundError,
} = require('../utils/errors');

/**
 * List customers with pagination, search, status filtering, and sorting.
 * @param {Object} filters
 * @returns {Promise<{ total: number, limit: number, offset: number, customers: Array<Object> }>}
 */
async function listCustomers({ search = null, status = null, sort = 'desc', limit = 20, offset = 0 } = {}) {
  let isActive = null;
  if (status === 'active') isActive = true;
  if (status === 'suspended') isActive = false;

  const { users, total } = await userModel.findUsersPaginated({
    search,
    isActive,
    role: 'customer',
    sort,
    limit,
    offset,
  });

  return {
    total,
    limit,
    offset,
    customers: users,
  };
}

/**
 * Retrieve customer profile along with aggregated server, order, and transaction summaries.
 * @param {string} customerId
 * @returns {Promise<Object>}
 */
async function getCustomerDetails(customerId) {
  const user = await userModel.findById(customerId);
  if (!user) {
    throw new NotFoundError('Customer not found', {}, 'USER_NOT_FOUND');
  }

  const [srvStats, ordStats, txStats] = await Promise.all([
    query('SELECT COUNT(*)::int AS total FROM panel_servers WHERE user_id = $1', [customerId]),
    query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
         COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
         COUNT(*) FILTER (WHERE status = 'uncertain')::int AS uncertain
       FROM orders WHERE user_id = $1`,
      [customerId]
    ),
    query(
      `SELECT currency, status, COUNT(*)::int AS count, COALESCE(SUM(amount), 0) AS total_amount
       FROM transactions
       WHERE user_id = $1
       GROUP BY currency, status`,
      [customerId]
    ),
  ]);

  return {
    customer: user,
    summary: {
      server_count: srvStats.rows[0]?.total || 0,
      orders: ordStats.rows[0] || { total: 0, completed: 0, pending: 0, failed: 0, uncertain: 0 },
      transactions_by_currency: txStats.rows,
    },
  };
}

/**
 * Activate, suspend, or reactivate an account while preserving all customer data
 * and preventing suspension of the last active administrator.
 *
 * @param {Object} adminUser
 * @param {string} targetUserId
 * @param {{ action?: string, is_active?: boolean, reason?: string }} payload
 * @param {Object} reqMeta
 * @returns {Promise<Object>}
 */
async function updateCustomerStatus(adminUser, targetUserId, payload, reqMeta = {}) {
  const target = await userModel.findById(targetUserId);
  if (!target) {
    throw new NotFoundError('User not found', {}, 'USER_NOT_FOUND');
  }

  const nextActive =
    payload.action === 'suspend'
      ? false
      : payload.action === 'activate' || payload.action === 'reactivate'
        ? true
        : payload.is_active;

  if (typeof nextActive !== 'boolean') {
    throw new BadRequestError('Valid status action or is_active boolean is required');
  }

  if (target.is_active === nextActive) {
    throw new ConflictError(
      `Account is already ${nextActive ? 'active' : 'suspended'}`,
      { is_active: target.is_active },
      'INVALID_STATUS_TRANSITION'
    );
  }

  if (!nextActive && target.role === 'admin') {
    const activeAdminCount = await userModel.countActiveAdmins();
    if (activeAdminCount <= 1) {
      throw new ConflictError(
        'Cannot suspend the last active administrator account',
        {},
        'LAST_ADMIN_PROTECTION'
      );
    }
  }

  const updated = await userModel.updateActiveStatus(targetUserId, nextActive);

  await auditLogModel.createAuditLog({
    userId: adminUser.id,
    action: nextActive ? 'CUSTOMER_ACCOUNT_ACTIVATED' : 'CUSTOMER_ACCOUNT_SUSPENDED',
    resourceType: 'user',
    resourceId: targetUserId,
    ipAddress: reqMeta.ip,
    userAgent: reqMeta.userAgent,
    status: 'success',
    details: {
      previous_active: target.is_active,
      new_active: nextActive,
      reason: payload.reason || null,
    },
  });

  return updated;
}

/**
 * Retrieve a customer's orders, transactions, servers, and provisioning history.
 * @param {string} customerId
 * @returns {Promise<Object>}
 */
async function getCustomerHistory(customerId) {
  const user = await userModel.findById(customerId);
  if (!user) {
    throw new NotFoundError('Customer not found', {}, 'USER_NOT_FOUND');
  }

  const [orders, transactions, serversRes, provRes] = await Promise.all([
    orderModel.findByUserId(customerId, { limit: 100, offset: 0 }),
    transactionModel.findByUserId(customerId, { limit: 100, offset: 0 }),
    panelServerModel.findPaginated({ userId: customerId, isAdmin: false, limit: 100, offset: 0 }),
    query(
      'SELECT * FROM provisioning_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100',
      [customerId]
    ),
  ]);

  return {
    customer: user,
    orders,
    transactions,
    servers: serversRes.servers,
    provisioning_logs: provRes.rows,
  };
}

/**
 * Admin: List provisioned servers across all customers with filtering & pagination.
 */
async function listServersAdmin(filters) {
  return panelServerModel.findPaginated({
    userId: filters.user_id || null,
    isAdmin: true,
    status: filters.status || null,
    providerKey: filters.provider_key || null,
    connectionId: filters.connection_id || null,
    packageId: filters.package_id || null,
    from: filters.from || null,
    to: filters.to || null,
    sort: filters.sort || 'desc',
    limit: filters.limit || 20,
    offset: filters.offset || 0,
  });
}

/**
 * Admin: Retrieve comprehensive server details including owner, connection, package, and provisioning logs.
 */
async function getServerDetailsAdmin(adminUser, serverId) {
  const baseDetails = await serverManagementService.getServerDetails(adminUser, serverId);
  const rawServer = await panelServerModel.findById(serverId);
  const owner = rawServer ? await userModel.findById(rawServer.user_id) : null;
  const connection =
    rawServer?.connection_id ? await panelConnectionModel.findById(rawServer.connection_id) : null;
  const provisioning =
    rawServer?.order_id ? await provisioningModel.findLatestByOrderId(rawServer.order_id) : null;

  return {
    ...baseDetails,
    owner,
    connection,
    provisioning,
  };
}

/**
 * Admin: Retrieve detailed order information including snapshot, transactions, and provisioning history.
 */
async function getOrderDetailsAdmin(orderId) {
  const order = await orderModel.findById(orderId);
  if (!order) {
    throw new NotFoundError('Order not found', {}, 'ORDER_NOT_FOUND');
  }

  const [customer, pkg, txRes, provLog, server] = await Promise.all([
    userModel.findById(order.user_id),
    order.package_id ? serverPackageModel.findById(order.package_id) : null,
    query('SELECT * FROM transactions WHERE order_id = $1 ORDER BY created_at DESC', [orderId]),
    provisioningModel.findLatestByOrderId(orderId),
    panelServerModel.findByOrderId(orderId),
  ]);

  return {
    order,
    customer,
    package: pkg,
    transactions: txRes.rows,
    provisioning: provLog,
    server,
  };
}

module.exports = {
  listCustomers,
  getCustomerDetails,
  updateCustomerStatus,
  getCustomerHistory,
  listServersAdmin,
  getServerDetailsAdmin,
  getOrderDetailsAdmin,
};

