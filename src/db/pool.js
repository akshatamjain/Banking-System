const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL must be set before the database pool is loaded.');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 3,
  // Neon and other hosted PostgreSQL providers require TLS in production.
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

pool.on('error', (err) => {
  console.error('Unexpected idle PostgreSQL client error:', err);
});

module.exports = pool;
