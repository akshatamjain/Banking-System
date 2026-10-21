const pool = require('../db/pool');
const AppError = require('../utils/app-error');

const cleanupIdempotencyKeys = async () => {
  const result = await pool.query(
    `DELETE FROM idempotency_keys
     WHERE created_at < NOW() - INTERVAL '24 hours'`,
  );
  return result.rowCount;
};

const cleanupRateLimitBuckets = async () => {
  const result = await pool.query(
    `DELETE FROM rate_limit_buckets
     WHERE last_refill_at < NOW() - INTERVAL '1 day'`,
  );
  return result.rowCount;
};

const cleanup = async () => {
  const idempotencyDeleted = await cleanupIdempotencyKeys();
  const rateLimitDeleted = await cleanupRateLimitBuckets();

  return {
    idempotencyKeysDeleted: idempotencyDeleted,
    rateLimitBucketsDeleted: rateLimitDeleted,
  };
};

module.exports = { cleanup };
