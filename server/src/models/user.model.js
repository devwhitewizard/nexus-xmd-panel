const { query } = require('../config/db');

const PUBLIC_USER_COLUMNS = 'id, email, username, role, is_active, wallet_balance, created_at, updated_at';

async function createUser({ email, username, passwordHash, role = 'customer' }) {
  const result = await query(
    `INSERT INTO users (email, username, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING ${PUBLIC_USER_COLUMNS}`,
    [email.toLowerCase(), username, passwordHash, role]
  );
  return result.rows[0];
}

async function findByEmail(email) {
  const result = await query(
    `SELECT ${PUBLIC_USER_COLUMNS}, password_hash FROM users WHERE email = $1`,
    [email.toLowerCase()]
  );
  return result.rows[0] || null;
}

async function findByUsername(username) {
  const result = await query(
    `SELECT ${PUBLIC_USER_COLUMNS} FROM users WHERE username = $1`,
    [username]
  );
  return result.rows[0] || null;
}

async function findById(id) {
  const result = await query(
    `SELECT ${PUBLIC_USER_COLUMNS} FROM users WHERE id = $1`,
    [id]
  );
  return result.rows[0] || null;
}

async function listUsers({ limit = 50, offset = 0 } = {}) {
  const result = await query(
    `SELECT ${PUBLIC_USER_COLUMNS} FROM users ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return result.rows;
}

/**
 * Paginated, searchable, and filterable customer/user listing for administrators.
 * Never returns password_hash.
 */
async function findUsersPaginated({
  search = null,
  isActive = null,
  role = 'customer',
  sort = 'desc',
  limit = 20,
  offset = 0,
} = {}) {
  const conditions = [];
  const values = [];

  if (role) {
    values.push(role);
    conditions.push(`role = $${values.length}`);
  }
  if (typeof isActive === 'boolean') {
    values.push(isActive);
    conditions.push(`is_active = $${values.length}`);
  }
  if (search) {
    values.push(`%${search}%`);
    const idx = values.length;
    conditions.push(`(username ILIKE $${idx} OR email ILIKE $${idx} OR id::text ILIKE $${idx})`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderDir = sort === 'asc' ? 'ASC' : 'DESC';

  const countRes = await query(`SELECT COUNT(*)::int AS total FROM users ${whereClause}`, values);
  const listValues = [...values, limit, offset];
  const rowsRes = await query(
    `SELECT ${PUBLIC_USER_COLUMNS} FROM users ${whereClause}
     ORDER BY created_at ${orderDir}
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues
  );

  return {
    users: rowsRes.rows,
    total: countRes.rows[0]?.total || 0,
  };
}

/**
 * Count active administrator accounts to prevent suspending the last active admin.
 */
async function countActiveAdmins() {
  const result = await query(
    "SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin' AND is_active = TRUE"
  );
  return result.rows[0]?.count || 0;
}

/**
 * Update a user's active/suspended status without deleting any associated records.
 */
async function updateActiveStatus(id, isActive) {
  const result = await query(
    `UPDATE users
     SET is_active = $2, updated_at = NOW()
     WHERE id = $1
     RETURNING ${PUBLIC_USER_COLUMNS}`,
    [id, isActive]
  );
  return result.rows[0] || null;
}

module.exports = {
  createUser,
  findByEmail,
  findByUsername,
  findById,
  listUsers,
  findUsersPaginated,
  countActiveAdmins,
  updateActiveStatus,
};

