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

describe('concurrent idempotency integration', () => {
  it('executes only one transfer for simultaneous requests with the same key', async () => {
    const source = (await request(app).post('/accounts').send()).body.account;
    const destination = (await request(app).post('/accounts').send()).body.account;
    await request(app).post(`/accounts/${source.id}/deposit`).send({ amount: 1000 });

    const body = { fromAccountId: source.id, toAccountId: destination.id, amount: 250 };
    const sendTransfer = () => request(app)
      .post('/transfers')
      .set('Idempotency-Key', 'same-key-concurrent-integration')
      .send(body);
    const responses = await Promise.all([sendTransfer(), sendTransfer()]);
    const transferRows = await pool.query(
      `SELECT id FROM transactions
       WHERE type = 'transfer' AND from_account_id = $1 AND to_account_id = $2`,
      [source.id, destination.id],
    );
    const balances = await pool.query(
      'SELECT id, balance FROM accounts WHERE id = ANY($1::bigint[]) ORDER BY id',
      [[source.id, destination.id]],
    );
    const ledgerRows = await pool.query(
      `SELECT account_id, direction, amount FROM ledger_entries
       WHERE transaction_id IN (SELECT id FROM transactions WHERE type = 'transfer')`,
    );

    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect(transferRows.rows).toHaveLength(1);
    expect(ledgerRows.rows).toHaveLength(2);
    expect(balances.rows.map((account) => account.balance)).toEqual(['750', '250']);
  });
});
