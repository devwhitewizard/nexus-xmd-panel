const { withTransaction } = require('../../config/db');
const pricingModel = require('../../models/resellerPricing.model');
const transactionModel = require('../../models/transaction.model');
const { AppError, BadRequestError, ForbiddenError } = require('../../utils/errors');

function roundMoney(value) {
  return Math.round(Number(value) * 10000) / 10000;
}

/**
 * Convert an amount using an explicitly configured exchange rate in PostgreSQL.
 * Never assumes TX === KES or invents conversion rates.
 */
async function convertWithConfiguredRate({ amount, fromCurrency, toCurrency }) {
  const from = String(fromCurrency).trim().toUpperCase();
  const to = String(toCurrency).trim().toUpperCase();
  const numericAmount = Number(amount);

  if (!Number.isFinite(numericAmount) || numericAmount < 0) {
    throw new BadRequestError('Amount must be a non-negative number', {}, 'INVALID_AMOUNT');
  }

  if (from === to) {
    return {
      fromCurrency: from,
      toCurrency: to,
      rate: 1,
      source: 'identity',
      originalAmount: roundMoney(numericAmount),
      convertedAmount: roundMoney(numericAmount),
    };
  }

  const rateRecord = await pricingModel.findExchangeRate(from, to);
  if (!rateRecord) {
    throw new AppError(
      `No active exchange rate configured for ${from} -> ${to}`,
      503,
      'EXCHANGE_RATE_NOT_CONFIGURED',
      { fromCurrency: from, toCurrency: to }
    );
  }

  const rate = Number(rateRecord.rate);
  return {
    fromCurrency: from,
    toCurrency: to,
    rate,
    source: rateRecord.source,
    originalAmount: roundMoney(numericAmount),
    convertedAmount: roundMoney(numericAmount * rate),
  };
}

/**
 * Build an immutable pricing snapshot separating customer revenue, wholesale TX cost,
 * provider-reported cost, internal platform cost, and margin.
 */
function buildPricingSnapshot({
  customerSellingPrice,
  customerCurrency,
  wholesaleCost = null,
  wholesaleCurrency = null,
  providerReportedCost = null,
  internalPlatformCost = 0,
  exchangeRateConversion = null,
  pricingSource = 'catalogue',
  metadata = {},
}) {
  const selling = roundMoney(customerSellingPrice);
  const internalCost = roundMoney(internalPlatformCost || 0);
  let convertedWholesale = null;
  let estimatedMargin = null;

  if (wholesaleCost !== null && wholesaleCost !== undefined) {
    if (wholesaleCurrency === customerCurrency) {
      convertedWholesale = roundMoney(wholesaleCost);
    } else if (exchangeRateConversion && exchangeRateConversion.toCurrency === customerCurrency) {
      convertedWholesale = roundMoney(exchangeRateConversion.convertedAmount);
    }
  }

  if (convertedWholesale !== null) {
    estimatedMargin = roundMoney(selling - convertedWholesale - internalCost);
  } else if (wholesaleCost === null) {
    estimatedMargin = roundMoney(selling - internalCost);
  }

  return {
    customer_selling_price: selling,
    customer_currency: String(customerCurrency).toUpperCase(),
    wholesale_cost: wholesaleCost !== null && wholesaleCost !== undefined ? roundMoney(wholesaleCost) : null,
    wholesale_currency: wholesaleCurrency ? String(wholesaleCurrency).toUpperCase() : null,
    provider_reported_cost: providerReportedCost !== null && providerReportedCost !== undefined ? roundMoney(providerReportedCost) : null,
    internal_platform_cost: internalCost,
    estimated_margin: estimatedMargin,
    exchange_rate: exchangeRateConversion
      ? {
          from_currency: exchangeRateConversion.fromCurrency,
          to_currency: exchangeRateConversion.toCurrency,
          rate: exchangeRateConversion.rate,
          source: exchangeRateConversion.source,
        }
      : null,
    pricing_source: pricingSource,
    captured_at: new Date().toISOString(),
    ...metadata,
  };
}

/**
 * Atomically check idempotency, lock customer wallet, verify non-negative balance,
 * debit customer_wallet, and create the pending order.
 */
async function chargeCustomerWalletAtomically({
  userId,
  amount,
  currency,
  idempotencyKey,
  serviceType,
  providerKey,
  requestPayload = {},
  pricingSnapshot,
  description = 'Platform service purchase',
}) {
  const chargeAmount = roundMoney(amount);
  if (!Number.isFinite(chargeAmount) || chargeAmount < 0) {
    throw new BadRequestError('Charge amount must be non-negative', {}, 'INVALID_CHARGE_AMOUNT');
  }

  return withTransaction(async (client) => {
    const existingOrderRes = await client.query(
      `SELECT * FROM orders
       WHERE user_id = $1
         AND service_type = $2
         AND request_payload->>'idempotency_key' = $3
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [userId, serviceType, idempotencyKey]
    );

    const existing = existingOrderRes.rows[0] || null;
    if (existing && ['pending', 'completed', 'uncertain'].includes(existing.status)) {
      return { created: false, order: existing };
    }

    const userRes = await client.query(
      'SELECT id, wallet_balance, is_active FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );
    const userRow = userRes.rows[0];
    if (!userRow) {
      throw new ForbiddenError('Customer account not found', {}, 'ACCOUNT_NOT_FOUND');
    }
    if (!userRow.is_active) {
      throw new ForbiddenError('Account is suspended', {}, 'ACCOUNT_SUSPENDED');
    }

    const currentBalance = Number(userRow.wallet_balance || 0);
    if (currentBalance < chargeAmount) {
      throw new AppError(
        `Insufficient wallet balance. Required ${chargeAmount} ${currency}, available ${currentBalance}`,
        402,
        'INSUFFICIENT_WALLET_BALANCE',
        { required: chargeAmount, available: currentBalance, currency }
      );
    }

    const newBalance = roundMoney(currentBalance - chargeAmount);
    await client.query(
      'UPDATE users SET wallet_balance = $2, updated_at = NOW() WHERE id = $1',
      [userId, newBalance]
    );

    const orderRes = await client.query(
      `INSERT INTO orders (
         user_id, provider_key, service_type, status, currency,
         charged_xd, balance_after, pricing_snapshot, request_payload
       )
       VALUES ($1, $2, $3, 'pending', $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        userId,
        providerKey,
        serviceType,
        currency,
        chargeAmount,
        newBalance,
        JSON.stringify(pricingSnapshot),
        JSON.stringify({ ...requestPayload, idempotency_key: idempotencyKey }),
      ]
    );
    const order = orderRes.rows[0];

    await client.query(
      `INSERT INTO transactions (
         user_id, order_id, ledger_type, direction, amount, currency,
         balance_after, status, description, metadata
       )
       VALUES ($1, $2, 'customer_wallet', 'debit', $3, $4, $5, 'completed', $6, $7)`,
      [
        userId,
        order.id,
        chargeAmount,
        currency,
        newBalance,
        description,
        JSON.stringify({ idempotencyKey, serviceType }),
      ]
    );

    return { created: true, order, balanceAfter: newBalance };
  });
}

/**
 * Atomically refund a failed or pending customer order back to users.wallet_balance.
 * Never refunds completed, uncertain, or already-refunded orders automatically.
 */
async function refundCustomerOrderAtomically({ orderId, reason = 'Order failed before completion' }) {
  return withTransaction(async (client) => {
    const orderRes = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
    const order = orderRes.rows[0];
    if (!order) {
      throw new AppError('Order not found for refund', 404, 'ORDER_NOT_FOUND');
    }
    if (!['pending', 'failed'].includes(order.status)) {
      throw new AppError(
        `Order in status "${order.status}" cannot be automatically refunded`,
        409,
        'REFUND_NOT_ELIGIBLE',
        { status: order.status }
      );
    }

    const refundAmount = roundMoney(order.pricing_snapshot?.customer_selling_price ?? order.charged_xd ?? 0);
    const currency = order.pricing_snapshot?.customer_currency || order.currency || 'KES';

    const userRes = await client.query(
      'SELECT id, wallet_balance FROM users WHERE id = $1 FOR UPDATE',
      [order.user_id]
    );
    const userRow = userRes.rows[0];
    const newBalance = roundMoney(Number(userRow.wallet_balance || 0) + refundAmount);

    await client.query(
      'UPDATE users SET wallet_balance = $2, updated_at = NOW() WHERE id = $1',
      [order.user_id, newBalance]
    );

    const updatedOrderRes = await client.query(
      `UPDATE orders SET status = 'refunded', error_message = COALESCE($2, error_message), updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [order.id, reason]
    );

    await client.query(
      `INSERT INTO transactions (
         user_id, order_id, ledger_type, direction, amount, currency,
         balance_after, status, description, metadata
       )
       VALUES ($1, $2, 'customer_wallet', 'credit', $3, $4, $5, 'refunded', $6, $7)`,
      [
        order.user_id,
        order.id,
        refundAmount,
        currency,
        newBalance,
        reason,
        JSON.stringify({ refundForOrderId: order.id }),
      ]
    );

    return { order: updatedOrderRes.rows[0], refundedAmount: refundAmount, balanceAfter: newBalance };
  });
}

async function recordProviderCostTransaction({
  orderId,
  amount,
  currency = 'TX',
  reference = null,
  status = 'completed',
  description = 'NyxTechs provider cost',
  metadata = {},
}) {
  return transactionModel.createTransaction({
    userId: null,
    orderId,
    ledgerType: 'nyxtechs_tx',
    direction: 'debit',
    amount: roundMoney(amount || 0),
    currency,
    bwmReference: reference,
    status,
    description,
    metadata,
  });
}

module.exports = {
  convertWithConfiguredRate,
  buildPricingSnapshot,
  chargeCustomerWalletAtomically,
  refundCustomerOrderAtomically,
  recordProviderCostTransaction,
};

