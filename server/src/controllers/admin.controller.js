const orderModel = require('../models/order.model');
const auditLogModel = require('../models/auditLog.model');
const platformSettingModel = require('../models/platformSetting.model');
const userModel = require('../models/user.model');
const adminManagementService = require('../services/adminManagement.service');
const adminMonitoringService = require('../services/adminMonitoring.service');
const serverManagementService = require('../services/serverManagement.service');
const { sendSuccess } = require('../utils/apiResponse');
const { BadRequestError } = require('../utils/errors');

function getReqMeta(req) {
  return {
    ip: req.ip,
    userAgent: req.get('user-agent') || null,
  };
}

/**
 * Admin: List platform orders with pagination, filtering, and sorting.
 */
async function listOrders(req, res, next) {
  try {
    const {
      user_id,
      status,
      package_id,
      provider_key,
      from,
      to,
      sort = 'desc',
      limit = 100,
      offset = 0,
    } = req.query;

    const orders = await orderModel.findAll({
      userId: user_id || null,
      status: status || null,
      packageId: package_id || null,
      providerKey: provider_key || null,
      from: from || null,
      to: to || null,
      sort: sort === 'asc' ? 'asc' : 'desc',
      limit: Math.min(Number(limit) || 100, 200),
      offset: Math.max(Number(offset) || 0, 0),
    });
    return sendSuccess(res, { message: 'Platform orders retrieved successfully', data: { orders } });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: Retrieve detailed order information including snapshot, transactions, and provisioning.
 */
async function getOrderDetails(req, res, next) {
  try {
    const data = await adminManagementService.getOrderDetailsAdmin(req.params.id);
    return sendSuccess(res, { message: 'Order details retrieved successfully', data });
  } catch (err) {
    return next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const users = await userModel.listUsers({
      limit: Math.min(Number(req.query.limit) || 50, 200),
      offset: Math.max(Number(req.query.offset) || 0, 0),
    });
    return sendSuccess(res, { message: 'Users retrieved successfully', data: { users } });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: List customers with search, status filtering, sorting, and pagination.
 */
async function listCustomers(req, res, next) {
  try {
    const { search, status, sort = 'desc', limit = 20, offset = 0 } = req.query;
    const data = await adminManagementService.listCustomers({
      search: search || null,
      status: status || null,
      sort: sort === 'asc' ? 'asc' : 'desc',
      limit: Math.min(Number(limit) || 20, 100),
      offset: Math.max(Number(offset) || 0, 0),
    });
    return sendSuccess(res, { message: 'Customers retrieved successfully', data });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: Retrieve customer profile and aggregated server/order/transaction summaries.
 */
async function getCustomerDetails(req, res, next) {
  try {
    const data = await adminManagementService.getCustomerDetails(req.params.id);
    return sendSuccess(res, { message: 'Customer details retrieved successfully', data });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: Suspend, activate, or reactivate a customer account.
 */
async function updateCustomerStatus(req, res, next) {
  try {
    const customer = await adminManagementService.updateCustomerStatus(
      req.user,
      req.params.id,
      req.validatedBody,
      getReqMeta(req)
    );
    return sendSuccess(res, {
      message: `Customer account ${customer.is_active ? 'activated' : 'suspended'} successfully`,
      data: { customer },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: Retrieve a customer's orders, transactions, servers, and provisioning history.
 */
async function getCustomerHistory(req, res, next) {
  try {
    const data = await adminManagementService.getCustomerHistory(req.params.id);
    return sendSuccess(res, { message: 'Customer history retrieved successfully', data });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: List provisioned servers across all customers with filtering & pagination.
 */
async function listServers(req, res, next) {
  try {
    const {
      user_id,
      provider_key,
      connection_id,
      package_id,
      status,
      from,
      to,
      sort = 'desc',
      limit = 20,
      offset = 0,
    } = req.query;

    const data = await adminManagementService.listServersAdmin({
      user_id,
      provider_key,
      connection_id,
      package_id,
      status,
      from,
      to,
      sort: sort === 'asc' ? 'asc' : 'desc',
      limit: Math.min(Number(limit) || 20, 100),
      offset: Math.max(Number(offset) || 0, 0),
    });
    return sendSuccess(res, { message: 'Servers retrieved successfully', data });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: Retrieve detailed server view including owner, connection, package, and provisioning.
 */
async function getServerDetails(req, res, next) {
  try {
    const data = await adminManagementService.getServerDetailsAdmin(req.user, req.params.id);
    return sendSuccess(res, { message: 'Server details retrieved successfully', data });
  } catch (err) {
    return next(err);
  }
}

function makeAdminPowerHandler(signal) {
  return async (req, res, next) => {
    try {
      const data = await serverManagementService.sendPowerAction(
        req.user,
        req.params.id,
        signal,
        getReqMeta(req)
      );
      return sendSuccess(res, {
        message: `Admin server ${signal} command accepted`,
        data,
      });
    } catch (err) {
      return next(err);
    }
  };
}

async function getServerResources(req, res, next) {
  try {
    const data = await serverManagementService.getServerResources(req.user, req.params.id);
    return sendSuccess(res, { message: 'Server resources retrieved successfully', data });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: List audit logs with filtering and pagination (append-only).
 */
async function listAuditLogs(req, res, next) {
  try {
    const {
      user_id,
      action,
      resource_type,
      status,
      from,
      to,
      search,
      limit = 100,
      offset = 0,
    } = req.query;

    const logs = await auditLogModel.listAuditLogs({
      userId: user_id || null,
      action: action || null,
      resourceType: resource_type || null,
      status: status || null,
      from: from || null,
      to: to || null,
      search: search || null,
      limit: Math.min(Number(limit) || 100, 200),
      offset: Math.max(Number(offset) || 0, 0),
    });
    return sendSuccess(res, { message: 'Audit logs retrieved successfully', data: { logs } });
  } catch (err) {
    return next(err);
  }
}

async function getSettings(req, res, next) {
  try {
    const settings = await platformSettingModel.listSettings();
    return sendSuccess(res, { message: 'Platform settings retrieved successfully', data: { settings } });
  } catch (err) {
    return next(err);
  }
}

async function upsertSetting(req, res, next) {
  try {
    const { key, value, description } = req.body || {};
    if (typeof key !== 'string' || key.length === 0 || value === undefined) {
      return next(new BadRequestError('key and value are required'));
    }
    const setting = await platformSettingModel.setSetting(key, value, description || null, req.user.id);
    return sendSuccess(res, { message: 'Platform setting saved successfully', data: { setting } });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: Aggregated platform dashboard summary (currency-grouped financials).
 */
async function getDashboardSummary(req, res, next) {
  try {
    const summary = await adminMonitoringService.getDashboardSummary();
    return sendSuccess(res, {
      message: 'Dashboard summary retrieved successfully',
      data: summary,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: Stored provider & connection health summary.
 */
async function getProviderHealth(req, res, next) {
  try {
    const health = await adminMonitoringService.getProviderHealthSummary();
    return sendSuccess(res, {
      message: 'Provider health retrieved successfully',
      data: health,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin: Safe system operational health diagnostics.
 */
async function getSystemHealth(req, res, next) {
  try {
    const health = await adminMonitoringService.getSystemHealth();
    return sendSuccess(res, {
      message: 'System health retrieved successfully',
      data: health,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listOrders,
  getOrderDetails,
  listUsers,
  listCustomers,
  getCustomerDetails,
  updateCustomerStatus,
  getCustomerHistory,
  listServers,
  getServerDetails,
  startServer: makeAdminPowerHandler('start'),
  stopServer: makeAdminPowerHandler('stop'),
  restartServer: makeAdminPowerHandler('restart'),
  getServerResources,
  listAuditLogs,
  getSettings,
  upsertSetting,
  getDashboardSummary,
  getProviderHealth,
  getSystemHealth,
};
