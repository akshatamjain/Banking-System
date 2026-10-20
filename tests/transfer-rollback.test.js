process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';

jest.mock('../src/db/pool', () => ({ connect: jest.fn() }));

const pool = require('../src/db/pool');
const accountService = require('../src/services/account.service');

const makeTransactionalClient = (persistedState, failAtLedgerInsert = 2) => {
  let workingState;
  let ledgerInsertCount = 0;

  const client = {
    release: jest.fn(),
    query: jest.fn(async (sql, values = []) => {
      const statement = sql.replace(/\s+/g, ' ').trim();

      if (statement === 'BEGIN') {
        workingState = {
          balances: new Map(persistedState.balances),
          transactions: [...persistedState.transactions],
          ledgerEntries: [...persistedState.ledgerEntries],
        };
        return { rowCount: 0, rows: [] };
      }

      if (statement.startsWith('SELECT id, user_id, balance FROM accounts')) {
        return {
          rowCount: 2,
          rows: [
            { id: '1', user_id: '10', balance: String(workingState.balances.get('1')) },
            { id: '2', user_id: '20', balance: String(workingState.balances.get('2')) },
          ],
        };
      }

      if (statement.startsWith('SELECT a.balance,')) {
        const accountId = String(values[0]);
        const ledgerBalance = workingState.ledgerEntries
          .filter((entry) => entry.accountId === accountId)
          .reduce((sum, entry) => sum + (entry.direction === 'credit' ? entry.amount : -entry.amount), 0n);
        return {
          rowCount: 1,
          rows: [{ balance: String(workingState.balances.get(accountId)), ledger_balance: String(ledgerBalance) }],
        };
      }

      if (statement.startsWith('UPDATE accounts SET balance = balance -')) {
        const [amount, accountId] = values;
        const key = String(accountId);
        const updatedBalance = workingState.balances.get(key) - BigInt(Number(amount));
        workingState.balances.set(key, updatedBalance);
        return {
          rowCount: 1,
          rows: [{ id: key, user_id: key === '1' ? '10' : '20', balance: String(updatedBalance) }],
        };
      }

      if (statement.startsWith('UPDATE accounts SET balance = balance +')) {
        const [amount, accountId] = values;
        const key = String(accountId);
        const updatedBalance = workingState.balances.get(key) + BigInt(Number(amount));
        workingState.balances.set(key, updatedBalance);
        return {
          rowCount: 1,
          rows: [{ id: key, user_id: key === '1' ? '10' : '20', balance: String(updatedBalance) }],
        };
      }

      if (statement.startsWith('INSERT INTO transactions')) {
        const transaction = { id: 'txn-1', type: values[0], amount: String(Number(values[1])) };
        workingState.transactions.push(transaction);
        return { rowCount: 1, rows: [transaction] };
      }

      if (statement.startsWith('INSERT INTO ledger_entries')) {
        ledgerInsertCount += 1;
        if (ledgerInsertCount === failAtLedgerInsert) {
          throw new Error('Injected failure during the second ledger entry.');
        }
        workingState.ledgerEntries.push({
          accountId: String(values[1]),
          direction: values[2],
          amount: BigInt(Number(values[3])),
          balanceAfter: BigInt(Number(values[4])),
        });
        return { rowCount: 1, rows: [] };
      }

      if (statement === 'ROLLBACK') {
        workingState = undefined;
        return { rowCount: 0, rows: [] };
      }

      if (statement === 'COMMIT') {
        persistedState.balances = workingState.balances;
        persistedState.transactions = workingState.transactions;
        persistedState.ledgerEntries = workingState.ledgerEntries;
        return { rowCount: 0, rows: [] };
      }

      throw new Error(`Unexpected SQL in transaction test: ${statement}`);
    }),
  };

  return client;
};

describe('transfer transaction rollback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('leaves balances and ledger unchanged when a ledger insert fails halfway through', async () => {
    const persistedState = {
      balances: new Map([['1', 7000n], ['2', 2000n]]),
      transactions: [],
      ledgerEntries: [
        { accountId: '1', direction: 'credit', amount: 7000n, balanceAfter: 7000n },
        { accountId: '2', direction: 'credit', amount: 2000n, balanceAfter: 2000n },
      ],
    };
    const initialBalances = new Map(persistedState.balances);
    const initialLedgerEntries = [...persistedState.ledgerEntries];
    const client = makeTransactionalClient(persistedState);
    pool.connect.mockResolvedValue(client);

    await expect(accountService.transfer(10, 1, 2, 500))
      .rejects.toThrow('Injected failure during the second ledger entry.');

    expect(persistedState.balances).toEqual(initialBalances);
    expect(persistedState.transactions).toHaveLength(0);
    expect(persistedState.ledgerEntries).toEqual(initialLedgerEntries);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('commits the debit, credit, transaction, and both ledger entries together', async () => {
    const persistedState = {
      balances: new Map([['1', 7000n], ['2', 2000n]]),
      transactions: [],
      ledgerEntries: [
        { accountId: '1', direction: 'credit', amount: 7000n, balanceAfter: 7000n },
        { accountId: '2', direction: 'credit', amount: 2000n, balanceAfter: 2000n },
      ],
    };
    const client = makeTransactionalClient(persistedState, null);
    pool.connect.mockResolvedValue(client);

    const result = await accountService.transfer(10, 1, 2, 500);

    expect(persistedState.balances).toEqual(new Map([['1', 6500n], ['2', 2500n]]));
    expect(persistedState.transactions).toHaveLength(1);
    expect(persistedState.ledgerEntries.slice(-2)).toEqual([
      { accountId: '1', direction: 'debit', amount: 500n, balanceAfter: 6500n },
      { accountId: '2', direction: 'credit', amount: 500n, balanceAfter: 2500n },
    ]);
    expect(result.transaction.type).toBe('transfer');
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(client.query).not.toHaveBeenCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
