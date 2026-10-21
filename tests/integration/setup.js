require('dotenv').config();

const { Pool } = require('pg');
const fs = require('fs/promises');
const path = require('path');

let pool;
let testUserId = 'test_clerk_user_' + Date.now();
let originalDatabaseUrl;

const validateTestDatabase = () => {
  const testUrl = process.env.TEST_DATABASE_URL;
  const prodUrl = process.env.DATABASE_URL;

  if (!testUrl) {
    throw new Error('TEST_DATABASE_URL must be set for integration tests');
  }

  // Check if they're the same database (not just the same string)
  const testDbName = testUrl.split('/').pop();
  const prodDbName = prodUrl.split('/').pop();
  
  if (testDbName === prodDbName) {
    throw new Error('TEST_DATABASE_URL must point to a different database than DATABASE_URL');
  }

  if (!testDbName.includes('test')) {
    throw new Error('TEST_DATABASE_URL database name must contain "test" for safety');
  }
};

const migrateTestDatabase = async () => {
  const migrationsDirectory = path.join(__dirname, '..', '..', 'db', 'migrations');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const migrationNames = (await fs.readdir(migrationsDirectory))
    .filter((name) => name.endsWith('.sql'))
    .sort();

  for (const name of migrationNames) {
    const existing = await pool.query(
      'SELECT 1 FROM schema_migrations WHERE name = $1',
      [name],
    );

    if (existing.rowCount > 0) {
      continue;
    }

    const sql = await fs.readFile(path.join(migrationsDirectory, name), 'utf8');
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
};

const truncateTables = async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Disable triggers temporarily to allow truncation
    await client.query('SET session_replication_role = replica');
    await client.query('TRUNCATE TABLE ledger_entries CASCADE');
    await client.query('TRUNCATE TABLE transactions CASCADE');
    await client.query('TRUNCATE TABLE idempotency_keys CASCADE');
    await client.query('TRUNCATE TABLE rate_limit_buckets CASCADE');
    await client.query('TRUNCATE TABLE accounts CASCADE');
    await client.query('TRUNCATE TABLE users CASCADE');
    await client.query('SET session_replication_role = DEFAULT');
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    await client.query('SET session_replication_role = DEFAULT');
    throw err;
  } finally {
    client.release();
  }
};

beforeAll(async () => {
  originalDatabaseUrl = process.env.DATABASE_URL;
  validateTestDatabase();
  // Set DATABASE_URL to TEST_DATABASE_URL for the app to use
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  pool = new Pool({
    connectionString: process.env.TEST_DATABASE_URL,
  });
  await migrateTestDatabase();
});

afterAll(async () => {
  await pool.end();
  // Restore original DATABASE_URL
  if (originalDatabaseUrl) {
    process.env.DATABASE_URL = originalDatabaseUrl;
  }
});

beforeEach(async () => {
  await truncateTables();
});

global.getIntegrationPool = () => pool;
global.getTestUserId = () => testUserId;
