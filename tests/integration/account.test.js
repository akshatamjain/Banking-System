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
const pool = global.getIntegrationPool();

describe('Account operations (integration)', () => {
  let testUserId;
  let accountId;

  beforeAll(() => {
    testUserId = global.getTestUserId();
  });

  it('creates a user and account', async () => {
    const response = await request(app).get('/me');
    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe('test@example.com');
  });

  it('creates an account', async () => {
    const response = await request(app).post('/accounts').send();
    expect(response.status).toBe(201);
    expect(response.body.account).toHaveProperty('id');
    expect(response.body.account).toHaveProperty('account_number');
    expect(response.body.account.balance).toBe('0');
    accountId = response.body.account.id;
  });

  it('deposits money', async () => {
    const response = await request(app)
      .post(`/accounts/${accountId}/deposit`)
      .send({ amount: 10000 }); // ₹100.00 in paise
    expect(response.status).toBe(200);
    expect(response.body.account.balance).toBe('10000');
  });

  it('withdraws money', async () => {
    const response = await request(app)
      .post(`/accounts/${accountId}/withdraw`)
      .send({ amount: 5000 }); // ₹50.00 in paise
    expect(response.status).toBe(200);
    expect(response.body.account.balance).toBe('5000');
  });

  it('returns 409 for insufficient funds', async () => {
    const response = await request(app)
      .post(`/accounts/${accountId}/withdraw`)
      .send({ amount: 10000 }); // More than balance
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('INSUFFICIENT_FUNDS');
  });

  it('returns account balance that matches ledger sum', async () => {
    const accountResponse = await request(app).get(`/accounts/${accountId}`);
    expect(accountResponse.status).toBe(200);
    const accountBalance = BigInt(accountResponse.body.account.balance);

    const ledgerResult = await pool.query(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0) AS ledger_sum
       FROM ledger_entries WHERE account_id = $1`,
      [accountId],
    );
    const ledgerSum = BigInt(ledgerResult.rows[0].ledger_sum);

    expect(accountBalance).toBe(ledgerSum);
  });
});
