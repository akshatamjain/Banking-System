const pool = require('../db/pool');

const BUCKET_CAPACITY = 10;
const REFILL_RATE_PER_SECOND = 1 / 6;

const rateLimit = async (req, res, next) => {
  try {
    // This upsert refills and spends a token atomically across all serverless instances.
    const result = await pool.query(
      `INSERT INTO rate_limit_buckets AS bucket (key, tokens, last_refill_at)
       VALUES ($1, $2 - 1, NOW())
       ON CONFLICT (key) DO UPDATE
       SET tokens = LEAST(
             $2::double precision,
             bucket.tokens + EXTRACT(EPOCH FROM (NOW() - bucket.last_refill_at)) * $3::double precision
           ) - 1,
           last_refill_at = NOW()
       WHERE LEAST(
               $2::double precision,
               bucket.tokens + EXTRACT(EPOCH FROM (NOW() - bucket.last_refill_at)) * $3::double precision
             ) >= 1
       RETURNING tokens`,
      [String(req.userId), BUCKET_CAPACITY, REFILL_RATE_PER_SECOND],
    );

    if (result.rowCount > 0) {
      return next();
    }

    const retryResult = await pool.query(
      `SELECT GREATEST(
                1,
                CEIL((1 - LEAST(
                  $2::double precision,
                  tokens + EXTRACT(EPOCH FROM (NOW() - last_refill_at)) * $3::double precision
                )) / $3::double precision)
              )::integer AS retry_after
       FROM rate_limit_buckets WHERE key = $1`,
      [String(req.userId), BUCKET_CAPACITY, REFILL_RATE_PER_SECOND],
    );
    const retryAfter = Math.max(1, Number(retryResult.rows[0]?.retry_after) || 1);

    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many money operations. Please try again later.',
      },
    });
  } catch (err) {
    return next(err);
  }
};

module.exports = rateLimit;
