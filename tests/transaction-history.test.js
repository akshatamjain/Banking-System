process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';

jest.mock('../src/db/pool', () => ({ query: jest.fn() }));

const pool = require('../src/db/pool');
const accountService = require('../src/services/account.service');

const transactionRow = (id, timestamp) => ({
  id: String(id),
  type: 'transfer',
  amount: '100',
  from_account_id: '1',
  to_account_id: '2',
  status: 'completed',
  created_at: new Date(timestamp),
  cursor_created_at: timestamp,
});

describe('account transaction history pagination', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses created_at and id as a stable cursor boundary and ends when no extra row exists', async () => {
    const sameTimestamp = '2026-10-21T12:00:00.123456Z';
    pool.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: '1' }] })
      .mockResolvedValueOnce({
        rowCount: 3,
        rows: [transactionRow(9, sameTimestamp), transactionRow(8, sameTimestamp), transactionRow(7, sameTimestamp)],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: '1' }] })
      .mockResolvedValueOnce({
        rowCount: 2,
        rows: [transactionRow(7, sameTimestamp), transactionRow(6, '2026-10-21T11:59:59.999999Z')],
      });

    const firstPage = await accountService.listAccountTransactions(10, 1, { limit: 2, cursor: null });
    const cursor = JSON.parse(Buffer.from(firstPage.nextCursor, 'base64url').toString('utf8'));
    const secondPage = await accountService.listAccountTransactions(10, 1, { limit: 2, cursor });

    expect(firstPage.transactions.map((transaction) => transaction.id)).toEqual(['9', '8']);
    expect(cursor).toEqual({ createdAt: sameTimestamp, id: '8' });
    expect(secondPage.transactions.map((transaction) => transaction.id)).toEqual(['7', '6']);
    expect(secondPage.nextCursor).toBeNull();
    expect(pool.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('(t.created_at, t.id) < ($2::timestamptz, $3::bigint)'),
      [1, null, null, 3],
    );
    expect(pool.query.mock.calls[1][0]).toContain('ORDER BY t.created_at DESC, t.id DESC');
    expect(pool.query).toHaveBeenNthCalledWith(
      4,
      expect.any(String),
      [1, sameTimestamp, '8', 3],
    );
  });
});
