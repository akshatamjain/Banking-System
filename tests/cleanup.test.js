process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';
process.env.CLERK_SECRET_KEY = 'sk_test_unit_test';
process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_unit_test';

jest.mock('@clerk/express', () => ({
  clerkMiddleware: () => (req, res, next) => next(),
  getAuth: jest.fn(() => ({ userId: null })),
}));

jest.mock('../src/db/pool', () => ({ query: jest.fn() }));

const request = require('supertest');
const pool = require('../src/db/pool');
const app = require('../src/app');

describe('cleanup endpoint authorization', () => {
  const originalSecret = process.env.CRON_SECRET;

  afterAll(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 401 without a Bearer token', async () => {
    process.env.CRON_SECRET = 'expected-secret';
    const response = await request(app).get('/internal/cleanup');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: { code: 'UNAUTHORIZED', message: 'Invalid authorization token' } });
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('returns 401 when CRON_SECRET is unset', async () => {
    delete process.env.CRON_SECRET;
    const response = await request(app)
      .get('/internal/cleanup')
      .set('Authorization', 'Bearer any-token');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('returns 401 for a wrong Bearer token', async () => {
    process.env.CRON_SECRET = 'expected-secret';
    const response = await request(app)
      .get('/internal/cleanup')
      .set('Authorization', 'Bearer wrong-secret');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('accepts the configured Bearer token', async () => {
    process.env.CRON_SECRET = 'expected-secret';
    pool.query
      .mockResolvedValueOnce({ rowCount: 2, rows: [] })
      .mockResolvedValueOnce({ rowCount: 3, rows: [] });

    const response = await request(app)
      .get('/internal/cleanup')
      .set('Authorization', 'Bearer expected-secret');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ idempotencyKeysDeleted: 2, rateLimitBucketsDeleted: 3 });
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

});
