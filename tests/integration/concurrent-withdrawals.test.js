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

describe('concurrent withdrawal integration', () => {
  let accountId;

  beforeAll(async () => {
    const accountResponse = await request(app).post('/accounts').send();
    accountId = accountResponse.body.account.id;
    expect(accountResponse.status).toBe(201);

    const deposit = await request(app).post(`/accounts/${accountId}/deposit`).send({ amount: 1000 });
    expect(deposit.status).toBe(200);
  });

  it('keeps balance nonnegative and ledger equal after concurrent withdrawals', async () => {
    const results = await Promise.all(
      Array.from({ length: 50 }, () => request(app)
        .post(`/accounts/${accountId}/withdraw`)
        .send({ amount: 100 })),
    );
    const succeeded = results.filter((result) => result.status === 200);
    const rejected = results.filter((result) => result.status === 409);
    const account = await pool.query('SELECT balance FROM accounts WHERE id = $1', [accountId]);
    const ledger = await pool.query(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0) AS balance
       FROM ledger_entries WHERE account_id = $1`,
      [accountId],
    );

    expect(succeeded).toHaveLength(10);
    expect(rejected).toHaveLength(40);
    expect(BigInt(account.rows[0].balance)).toBeGreaterThanOrEqual(0n);
    expect(BigInt(account.rows[0].balance)).toBe(0n);
    expect(BigInt(ledger.rows[0].balance)).toBe(BigInt(account.rows[0].balance));
  });
});
