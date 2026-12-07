const { query } = require('../config/db');

async function upsertExchangeRate({ fromCurrency, toCurrency, rate, source = 'admin_manual', isActive = true, updatedBy = null }) {
  const from = String(fromCurrency).trim().toUpperCase();
  const to = String(toCurrency).trim().toUpperCase();
  const result = await query(
    `INSERT INTO reseller_exchange_rates (from_currency, to_currency, rate, source, is_active, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (from_currency, to_currency)
     DO UPDATE SET rate = EXCLUDED.rate,
                   source = EXCLUDED.source,
                   is_active = EXCLUDED.is_active,
                   updated_by = EXCLUDED.updated_by,
                   updated_at = NOW()
     RETURNING *`,
    [from, to, rate, source, isActive, updatedBy]
  );
  return result.rows[0];
}

async function findExchangeRate(fromCurrency, toCurrency) {
  const from = String(fromCurrency).trim().toUpperCase();
  const to = String(toCurrency).trim().toUpperCase();
  const result = await query(
    'SELECT * FROM reseller_exchange_rates WHERE from_currency = $1 AND to_currency = $2 AND is_active = TRUE',
    [from, to]
  );
  return result.rows[0] || null;
}

async function listExchangeRates() {
  const result = await query('SELECT * FROM reseller_exchange_rates ORDER BY from_currency ASC, to_currency ASC');
  return result.rows;
}

// --- NyxTechs Template Catalogue ---
async function createTemplateEntry(data) {
  const result = await query(
    `INSERT INTO nyxtechs_template_catalogue (
       upstream_template_id, name, slug, description, category, icon_url,
       selling_price, currency, wholesale_tx_cost, is_enabled, created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [
      data.upstreamTemplateId,
      data.name,
      data.slug,
      data.description || null,
      data.category || 'bot-template',
      data.iconUrl || null,
      data.sellingPrice,
      data.currency || 'KES',
      data.wholesaleTxCost ?? null,
      data.isEnabled !== undefined ? Boolean(data.isEnabled) : true,
      data.createdBy || null,
    ]
  );
  return result.rows[0];
}

async function findTemplateById(id) {
  const result = await query('SELECT * FROM nyxtechs_template_catalogue WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function listTemplatesAdmin() {
  const result = await query('SELECT * FROM nyxtechs_template_catalogue ORDER BY created_at DESC');
  return result.rows;
}

async function listTemplatesPublic() {
  const result = await query(
    `SELECT id, name, slug, description, category, icon_url, selling_price, currency, is_enabled, created_at
     FROM nyxtechs_template_catalogue
     WHERE is_enabled = TRUE
     ORDER BY created_at DESC`
  );
  return result.rows;
}

async function updateTemplateEntry(id, fields) {
  const allowed = {
    name: 'name',
    slug: 'slug',
    description: 'description',
    category: 'category',
    iconUrl: 'icon_url',
    sellingPrice: 'selling_price',
    currency: 'currency',
    wholesaleTxCost: 'wholesale_tx_cost',
    isEnabled: 'is_enabled',
  };
  const sets = [];
  const values = [id];
  for (const [k, col] of Object.entries(allowed)) {
    if (fields[k] !== undefined) {
      values.push(fields[k]);
      sets.push(`${col} = $${values.length}`);
    }
  }
  if (!sets.length) return findTemplateById(id);
  sets.push('updated_at = NOW()');
  const result = await query(
    `UPDATE nyxtechs_template_catalogue SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
    values
  );
  return result.rows[0] || null;
}

// --- NyxTechs Boost Catalogue ---
async function createBoostEntry(data) {
  const result = await query(
    `INSERT INTO nyxtechs_boost_catalogue (
       upstream_service_id, name, slug, description, category, pricing_mode,
       selling_price_per_1000, markup_percent, currency, min_quantity, max_quantity,
       is_enabled, created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING *`,
    [
      data.upstreamServiceId,
      data.name,
      data.slug,
      data.description || null,
      data.category || 'social-boost',
      data.pricingMode || 'fixed',
      data.sellingPricePer1000 ?? null,
      data.markupPercent ?? null,
      data.currency || 'KES',
      data.minQuantity ?? 10,
      data.maxQuantity ?? 100000,
      data.isEnabled !== undefined ? Boolean(data.isEnabled) : true,
      data.createdBy || null,
    ]
  );
  return result.rows[0];
}

async function findBoostById(id) {
  const result = await query('SELECT * FROM nyxtechs_boost_catalogue WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function listBoostAdmin() {
  const result = await query('SELECT * FROM nyxtechs_boost_catalogue ORDER BY created_at DESC');
  return result.rows;
}

async function listBoostPublic() {
  const result = await query(
    `SELECT id, name, slug, description, category, pricing_mode,
            selling_price_per_1000, markup_percent, currency, min_quantity, max_quantity, is_enabled
     FROM nyxtechs_boost_catalogue
     WHERE is_enabled = TRUE
     ORDER BY created_at DESC`
  );
  return result.rows;
}

async function updateBoostEntry(id, fields) {
  const allowed = {
    name: 'name',
    slug: 'slug',
    description: 'description',
    category: 'category',
    pricingMode: 'pricing_mode',
    sellingPricePer1000: 'selling_price_per_1000',
    markupPercent: 'markup_percent',
    currency: 'currency',
    minQuantity: 'min_quantity',
    maxQuantity: 'max_quantity',
    isEnabled: 'is_enabled',
  };
  const sets = [];
  const values = [id];
  for (const [k, col] of Object.entries(allowed)) {
    if (fields[k] !== undefined) {
      values.push(fields[k]);
      sets.push(`${col} = $${values.length}`);
    }
  }
  if (!sets.length) return findBoostById(id);
  sets.push('updated_at = NOW()');
  const result = await query(
    `UPDATE nyxtechs_boost_catalogue SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
    values
  );
  return result.rows[0] || null;
}

async function getRevenueAndCostReport({ from = null, to = null } = {}) {
  const conditions = [];
  const values = [];
  if (from) {
    values.push(from);
    conditions.push(`created_at >= $${values.length}`);
  }
  if (to) {
    values.push(to);
    conditions.push(`created_at <= $${values.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const ordersRes = await query(
    `SELECT service_type, status, currency, COUNT(*)::int AS order_count,
            COALESCE(SUM((pricing_snapshot->>'customer_selling_price')::numeric), 0) AS total_customer_revenue,
            COALESCE(SUM((pricing_snapshot->>'wholesale_cost')::numeric), 0) AS total_wholesale_cost,
            COALESCE(SUM((pricing_snapshot->>'internal_platform_cost')::numeric), 0) AS total_internal_cost
     FROM orders
     ${where}
     GROUP BY service_type, status, currency
     ORDER BY service_type ASC`,
    values
  );

  const txRes = await query(
    `SELECT ledger_type, direction, currency, status, COUNT(*)::int AS tx_count,
            COALESCE(SUM(amount), 0) AS total_amount
     FROM transactions
     ${where}
     GROUP BY ledger_type, direction, currency, status
     ORDER BY ledger_type ASC`,
    values
  );

  return {
    ordersSummary: ordersRes.rows,
    ledgerSummary: txRes.rows,
  };
}

module.exports = {
  upsertExchangeRate,
  findExchangeRate,
  listExchangeRates,
  createTemplateEntry,
  findTemplateById,
  listTemplatesAdmin,
  listTemplatesPublic,
  updateTemplateEntry,
  createBoostEntry,
  findBoostById,
  listBoostAdmin,
  listBoostPublic,
  updateBoostEntry,
  getRevenueAndCostReport,
};

