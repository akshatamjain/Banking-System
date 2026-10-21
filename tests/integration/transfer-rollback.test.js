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

describe('transfer rollback integration', () => {
  it('leaves both balances and ledger unchanged when a ledger insert fails', async () => {
    const sourceResponse = await request(app).post('/accounts').send();
    const destinationResponse = await request(app).post('/accounts').send();
    const sourceId = sourceResponse.body.account.id;
    const destinationId = destinationResponse.body.account.id;
    await request(app).post(`/accounts/${sourceId}/deposit`).send({ amount: 5000 });

    const before = await pool.query(
      `SELECT id, balance FROM accounts WHERE id = ANY($1::bigint[]) ORDER BY id`,
      [[sourceId, destinationId]],
    );
    const ledgerBefore = await pool.query(
      'SELECT COUNT(*)::integer AS count FROM ledger_entries WHERE account_id = ANY($1::bigint[])',
      [[sourceId, destinationId]],
    );

    await pool.query(`
      CREATE FUNCTION integration_fail_ledger_insert() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'injected transfer failure';
      END;
      $$ LANGUAGE plpgsql
    `);
    await pool.query(`
      CREATE TRIGGER integration_fail_ledger_insert
      BEFORE INSERT ON ledger_entries
      FOR EACH ROW EXECUTE FUNCTION integration_fail_ledger_insert()
    `);

    let response;
    try {
      response = await request(app)
        .post('/transfers')
        .set('Idempotency-Key', 'rollback-integration-key')
        .send({ fromAccountId: sourceId, toAccountId: destinationId, amount: 1000 });
    } finally {
      await pool.query('DROP TRIGGER IF EXISTS integration_fail_ledger_insert ON ledger_entries');
      await pool.query('DROP FUNCTION IF EXISTS integration_fail_ledger_insert()');
    }

    const after = await pool.query(
      `SELECT id, balance FROM accounts WHERE id = ANY($1::bigint[]) ORDER BY id`,
      [[sourceId, destinationId]],
    );
    const ledgerAfter = await pool.query(
      'SELECT COUNT(*)::integer AS count FROM ledger_entries WHERE account_id = ANY($1::bigint[])',
      [[sourceId, destinationId]],
    );

    expect(response.status).toBe(500);
    expect(after.rows).toEqual(before.rows);
    expect(ledgerAfter.rows[0].count).toBe(ledgerBefore.rows[0].count);
  });
});
