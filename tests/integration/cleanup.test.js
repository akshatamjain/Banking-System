process.env.CRON_SECRET = 'test-secret-123';

jest.mock('@clerk/express', () => ({
  clerkMiddleware: () => (req, res, next) => next(),
}));

const request = require('supertest');
const app = require('../../src/app');

describe('Cleanup endpoint (integration)', () => {
  it('returns 401 without authorization', async () => {
    const response = await request(app).get('/internal/cleanup');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 401 with invalid token', async () => {
    const response = await request(app)
      .get('/internal/cleanup')
      .set('Authorization', 'Bearer wrong-token');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('runs cleanup with valid Bearer token', async () => {
    const response = await request(app)
      .get('/internal/cleanup')
      .set('Authorization', 'Bearer test-secret-123');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('idempotencyKeysDeleted');
    expect(response.body).toHaveProperty('rateLimitBucketsDeleted');
  });

});
