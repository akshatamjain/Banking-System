process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';

jest.mock('../src/db/pool', () => ({ connect: jest.fn() }));

const pool = require('../src/db/pool');
const accountService = require('../src/services/account.service');

const makeLockedAccountClient = (state, acquireAccountLock) => {
  let balanceAfterLock;
  let unlock;
  let pendingEntries = [];
  let pendingTransactions = [];

  const client = {
    release: jest.fn(),
    query: jest.fn(async (sql, values = []) => {
      const statement = sql.replace(/\s+/g, ' ').trim();

      if (statement === 'BEGIN') {
        pendingEntries = [];
        pendingTransactions = [];
        return { rowCount: 0, rows: [] };
      }

      if (statement.includes('FROM accounts WHERE id = $1 AND user_id = $2 FOR UPDATE')) {
        unlock = await acquireAccountLock();
        balanceAfterLock = state.balance;
        return {
          rowCount: 1,
          rows: [{ id: '1', user_id: '10', account_number: '100000000001', balance: String(balanceAfterLock) }],
        };
      }

      if (statement.startsWith('UPDATE accounts SET balance = balance -')) {
        balanceAfterLock -= BigInt(values[0]);
        return {
          rowCount: 1,
          rows: [{ id: '1', user_id: '10', account_number: '100000000001', balance: String(balanceAfterLock) }],
        };
      }

      if (statement.startsWith('INSERT INTO transactions')) {
        const transaction = { id: `tx-${state.nextTransactionId++}`, type: values[0], amount: values[1] };
        pendingTransactions.push(transaction);
        return { rowCount: 1, rows: [transaction] };
      }

      if (statement.startsWith('INSERT INTO ledger_entries')) {
        pendingEntries.push({ direction: values[2], amount: BigInt(values[3]) });
        return { rowCount: 1, rows: [] };
      }

      if (statement.startsWith('SELECT a.balance,')) {
        const ledgerBalance = [...state.entries, ...pendingEntries]
          .reduce((total, entry) => total + (entry.direction === 'credit' ? entry.amount : -entry.amount), 0n);
        return {
          rowCount: 1,
          rows: [{ balance: String(balanceAfterLock), ledger_balance: String(ledgerBalance) }],
        };
      }

      if (statement === 'COMMIT') {
        state.balance = balanceAfterLock;
        state.entries.push(...pendingEntries);
        state.transactions.push(...pendingTransactions);
        unlock();
        unlock = undefined;
        return { rowCount: 0, rows: [] };
      }

      if (statement === 'ROLLBACK') {
        unlock?.();
        unlock = undefined;
        return { rowCount: 0, rows: [] };
      }

      throw new Error(`Unexpected SQL in concurrent withdrawal test: ${statement}`);
    }),
  };

  return client;
};

const makeLockQueue = () => {
  let nextLock = Promise.resolve();

  return async () => {
    const previousLock = nextLock;
    let releaseLock;
    nextLock = new Promise((resolve) => {
      releaseLock = resolve;
    });
    await previousLock;
    return releaseLock;
  };
};

describe('concurrent withdrawals', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('never goes below zero and allows exactly the affordable withdrawals', async () => {
    const state = {
      balance: 1000n,
      entries: [{ direction: 'credit', amount: 1000n }],
      transactions: [],
      nextTransactionId: 1,
    };
    const acquireAccountLock = makeLockQueue();
    pool.connect.mockImplementation(async () => makeLockedAccountClient(state, acquireAccountLock));

    const results = await Promise.allSettled(
      Array.from({ length: 50 }, () => accountService.withdraw(10, 1, 100)),
    );
    const succeeded = results.filter((result) => result.status === 'fulfilled').length;
    const debitTotal = state.entries
      .reduce((total, entry) => total + (entry.direction === 'debit' ? entry.amount : 0n), 0n);

    expect(state.balance).toBeGreaterThanOrEqual(0n);
    expect(state.balance).toBe(0n);
    expect(succeeded).toBe(10);
    expect(state.transactions).toHaveLength(10);
    expect(debitTotal).toBe(1000n);
  });
});
