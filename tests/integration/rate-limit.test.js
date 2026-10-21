process.env.CLERK_SECRET_KEY = 'sk_test_integration';
process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_integration';

jest.mock('@clerk/express', () => ({
  clerkMiddleware: () => (req, res, next) => next(),
  getAuth: jest.fn(() => ({ userId: global.getTestUserId() })),
  clerkClient: {
    users: {
      getUser: jest.fn(() => ({
        firstName: 'Test',
        lastName: 'User',
        primaryEmailAddress: { emailAddress: 'test@example.com' },
      })),
    },
  },
}));

const request = require('supertest');
const app = require('../../src/app');

describe('PostgreSQL rate limiter integration', () => {
  it('returns 429 with Retry-After after the token bucket is exhausted', async () => {
    const account = (await request(app).post('/accounts').send()).body.account;
    const responses = await Promise.all(
      Array.from({ length: 12 }, () => request(app)
        .post(`/accounts/${account.id}/deposit`)
        .send({ amount: 1 })),
    );
    const limited = responses.find((response) => response.status === 429);

    expect(limited).toBeDefined();
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });
});
