require('dotenv').config();

const { Pool } = require('pg');
const fs = require('fs/promises');
const path = require('path');

const parseDatabaseUrl = (value, name) => {
  try {
    const parsed = new URL(value);
    const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
    if (!parsed.hostname || !database) throw new Error();
    return { host: parsed.hostname, database };
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL connection URL`);
  }
};

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) {
  throw new Error('TEST_DATABASE_URL must be set for integration tests');
}

const testDatabase = parseDatabaseUrl(testUrl, 'TEST_DATABASE_URL');
if (!testDatabase.database.toLowerCase().includes('test')) {
  throw new Error('TEST_DATABASE_URL database name must contain "test" for safety');
}

if (process.env.DATABASE_URL) {
  const applicationDatabase = parseDatabaseUrl(process.env.DATABASE_URL, 'DATABASE_URL');
  if (
    testDatabase.host.toLowerCase() === applicationDatabase.host.toLowerCase()
    && testDatabase.database === applicationDatabase.database
  ) {
    throw new Error('TEST_DATABASE_URL must point to a different host/database from DATABASE_URL');
  }
}

// Set this before Jest imports any test module, including the Express app.
process.env.DATABASE_URL = testUrl;

let testUserId = `test_clerk_user_${Date.now()}`;
const pool = new Pool({ connectionString: testUrl });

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
    const existing = await pool.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
    if (existing.rowCount > 0) continue;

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
    await client.query('SET session_replication_role = replica');
    await client.query(`TRUNCATE TABLE
      ledger_entries, transactions, idempotency_keys, rate_limit_buckets, accounts, users
      RESTART IDENTITY CASCADE`);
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

global.integrationPool = pool;
global.getIntegrationPool = () => pool;
global.getTestUserId = () => testUserId;
global.prepareIntegrationDatabase = async () => {
  await migrateTestDatabase();
  await truncateTables();
  testUserId = `test_clerk_user_${Date.now()}`;
};
