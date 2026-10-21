process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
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

jest.mock('../../src/middleware/rate-limit', () => (req, res, next) => next());

const request = require('supertest');
const app = require('../../src/app');

describe('Transaction history pagination (integration)', () => {
  let testUserId;
  let accountId;

  beforeAll(async () => {
    testUserId = global.getTestUserId();

    const acc = await request(app).post('/accounts').send();
    accountId = acc.body.account.id;

    await request(app)
      .post(`/accounts/${accountId}/deposit`)
      .send({ amount: 10000 });

    // Create multiple transactions
    for (let i = 0; i < 25; i++) {
      await request(app)
        .post(`/accounts/${accountId}/withdraw`)
        .send({ amount: 1 });
    }
  });

  it('paginates transaction history with limit', async () => {
    const response = await request(app)
      .get(`/accounts/${accountId}/transactions?limit=20`);

    expect(response.status).toBe(200);
    expect(response.body.transactions).toHaveLength(20);
    expect(response.body.nextCursor).toBeDefined();
  });

  it('uses cursor to load more transactions', async () => {
    const page1 = await request(app)
      .get(`/accounts/${accountId}/transactions?limit=20`);

    const page2 = await request(app)
      .get(`/accounts/${accountId}/transactions?limit=20&cursor=${page1.body.nextCursor}`);

    expect(page2.status).toBe(200);
    expect(page2.body.transactions.length).toBeGreaterThan(0);
    expect(page2.body.transactions).not.toEqual(page1.body.transactions);
  });
});
