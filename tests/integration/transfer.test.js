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

describe('Transfer operations (integration)', () => {
  let testUserId;
  let account1Id;
  let account2Id;

  beforeAll(async () => {
    testUserId = global.getTestUserId();

    // Create two accounts
    const acc1 = await request(app).post('/accounts').send();
    account1Id = acc1.body.account.id;

    const acc2 = await request(app).post('/accounts').send();
    account2Id = acc2.body.account.id;

    // Deposit initial balance
    await request(app)
      .post(`/accounts/${account1Id}/deposit`)
      .send({ amount: 10000 });
  });

  it('transfers money between accounts', async () => {
    const response = await request(app)
      .post('/transfers')
      .set('Idempotency-Key', 'basic-transfer-integration')
      .send({
        fromAccountId: account1Id,
        toAccountId: account2Id,
        amount: 5000,
      });

    expect(response.status).toBe(201);
    expect(response.body.transaction.type).toBe('transfer');
  });

  it('returns 409 for insufficient funds on transfer', async () => {
    const response = await request(app)
      .post('/transfers')
      .set('Idempotency-Key', 'insufficient-transfer-integration')
      .send({
        fromAccountId: account1Id,
        toAccountId: account2Id,
        amount: 100000, // More than balance
      });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('INSUFFICIENT_FUNDS');
  });

  it('handles idempotent replay', async () => {
    const idempotencyKey = 'test-key-' + Date.now();
    const body = {
      fromAccountId: account1Id,
      toAccountId: account2Id,
      amount: 1000,
    };

    const response1 = await request(app)
      .post('/transfers')
      .set('Idempotency-Key', idempotencyKey)
      .send(body);

    expect(response1.status).toBe(201);

    const response2 = await request(app)
      .post('/transfers')
      .set('Idempotency-Key', idempotencyKey)
      .send(body);

    expect(response2.status).toBe(201);
    expect(response2.body.transaction.id).toBe(response1.body.transaction.id);
  });

  it('returns 422 for idempotency key reuse with different body', async () => {
    const idempotencyKey = 'test-key-diff-' + Date.now();

    await request(app)
      .post('/transfers')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        fromAccountId: account1Id,
        toAccountId: account2Id,
        amount: 100,
      });

    const response = await request(app)
      .post('/transfers')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        fromAccountId: account1Id,
        toAccountId: account2Id,
        amount: 200, // Different amount
      });

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('blocks ledger UPDATE operations', async () => {
    try {
      await pool.query('UPDATE ledger_entries SET amount = 999 WHERE account_id = $1', [account1Id]);
      throw new Error('Should have failed');
    } catch (err) {
      expect(err.message).toContain('ledger_entries is append-only');
    }
  });

  it('blocks ledger DELETE operations', async () => {
    try {
      await pool.query('DELETE FROM ledger_entries WHERE account_id = $1', [account1Id]);
      throw new Error('Should have failed');
    } catch (err) {
      expect(err.message).toContain('ledger_entries is append-only');
    }
  });
});
