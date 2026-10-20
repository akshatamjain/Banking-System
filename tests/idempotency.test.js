process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';

jest.mock('../src/db/pool', () => ({ connect: jest.fn() }));

const pool = require('../src/db/pool');
const accountService = require('../src/services/account.service');

const makeTransactionLockQueue = () => {
  let previous = Promise.resolve();

  return () => {
    const current = previous;
    let release;
    previous = new Promise((resolve) => {
      release = resolve;
    });
    return current.then(() => release);
  };
};

const cloneState = (state) => ({
  accounts: new Map([...state.accounts].map(([id, account]) => [id, { ...account }])),
  transactions: [...state.transactions],
  ledgerEntries: [...state.ledgerEntries],
  idempotency: new Map([...state.idempotency].map(([key, value]) => [key, { ...value }])),
  nextTransactionId: state.nextTransactionId,
});

const makeClient = (state, acquireLock) => {
  let working;
  let releaseLock;

  const client = {
    release: jest.fn(),
    query: jest.fn(async (sql, values = []) => {
      const statement = sql.replace(/\s+/g, ' ').trim();

      if (statement === 'BEGIN') {
        releaseLock = await acquireLock();
        working = cloneState(state);
        return { rowCount: 0, rows: [] };
      }
      if (statement.startsWith('INSERT INTO idempotency_keys')) {
        const mapKey = `${values[1]}:${values[0]}`;
        if (working.idempotency.has(mapKey)) {
          return { rowCount: 0, rows: [] };
        }
        working.idempotency.set(mapKey, {
          request_hash: values[2], response_status: null, response_body: null,
        });
        return { rowCount: 1, rows: [{ key: values[0] }] };
      }
      if (statement.startsWith('SELECT request_hash, response_status, response_body')) {
        const saved = working.idempotency.get(`${values[1]}:${values[0]}`);
        return { rowCount: saved ? 1 : 0, rows: saved ? [saved] : [] };
      }
      if (statement.startsWith('SELECT id, user_id, balance FROM accounts')) {
        return {
          rowCount: 2,
          rows: values.map((id) => working.accounts.get(String(id))),
        };
      }
      if (statement.startsWith('UPDATE accounts SET balance = balance -')) {
        const [amount, accountId] = values;
        const account = working.accounts.get(String(accountId));
        account.balance -= BigInt(Number(amount));
        return { rowCount: 1, rows: [{ ...account, balance: String(account.balance) }] };
      }
      if (statement.startsWith('UPDATE accounts SET balance = balance +')) {
        const [amount, accountId] = values;
        const account = working.accounts.get(String(accountId));
        account.balance += BigInt(Number(amount));
        return { rowCount: 1, rows: [{ ...account, balance: String(account.balance) }] };
      }
      if (statement.startsWith('INSERT INTO transactions')) {
        const transaction = {
          id: String(working.nextTransactionId++),
          type: values[0],
          amount: String(Number(values[1])),
          from_account_id: values[2],
          to_account_id: values[3],
          status: 'completed',
        };
        working.transactions.push(transaction);
        return { rowCount: 1, rows: [transaction] };
      }
      if (statement.startsWith('INSERT INTO ledger_entries')) {
        working.ledgerEntries.push({
          accountId: String(values[1]),
          direction: values[2],
          amount: BigInt(Number(values[3])),
        });
        return { rowCount: 1, rows: [] };
      }
      if (statement.startsWith('SELECT a.balance,')) {
        const accountId = String(values[0]);
        const ledgerBalance = working.ledgerEntries
          .filter((entry) => entry.accountId === accountId)
          .reduce((sum, entry) => sum + (entry.direction === 'credit' ? entry.amount : -entry.amount), 0n);
        return {
          rowCount: 1,
          rows: [{ balance: String(working.accounts.get(accountId).balance), ledger_balance: String(ledgerBalance) }],
        };
      }
      if (statement.startsWith('UPDATE idempotency_keys SET response_status')) {
        const [key, userId, responseStatus, responseBody] = values;
        const saved = working.idempotency.get(`${userId}:${key}`);
        saved.response_status = responseStatus;
        saved.response_body = JSON.parse(responseBody);
        return { rowCount: 1, rows: [] };
      }
      if (statement === 'COMMIT') {
        Object.assign(state, working);
        releaseLock();
        releaseLock = undefined;
        return { rowCount: 0, rows: [] };
      }
      if (statement === 'ROLLBACK') {
        releaseLock?.();
        releaseLock = undefined;
        return { rowCount: 0, rows: [] };
      }

      throw new Error(`Unexpected SQL in idempotency test: ${statement}`);
    }),
  };

  return client;
};

const makeState = () => ({
  accounts: new Map([
    ['1', { id: '1', user_id: '10', balance: 1000n }],
    ['2', { id: '2', user_id: '20', balance: 500n }],
  ]),
  transactions: [],
  ledgerEntries: [
    { accountId: '1', direction: 'credit', amount: 1000n },
    { accountId: '2', direction: 'credit', amount: 500n },
  ],
  idempotency: new Map(),
  nextTransactionId: 1,
});

describe('transfer idempotency', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('runs concurrent requests with the same key and body only once', async () => {
    const state = makeState();
    const acquireLock = makeTransactionLockQueue();
    pool.connect.mockImplementation(async () => makeClient(state, acquireLock));
    const request = () => accountService.transferIdempotently(10, 'retry-key', 1, 2, 100);

    const results = await Promise.all([request(), request()]);

    expect(results.map((result) => result.replayed).sort()).toEqual([false, true]);
    expect(results[0].body).toEqual(results[1].body);
    expect(state.transactions).toHaveLength(1);
    expect(state.accounts.get('1').balance).toBe(900n);
    expect(state.accounts.get('2').balance).toBe(600n);
  });

  it('returns 422 when a key is reused with a different request body', async () => {
    const state = makeState();
    const acquireLock = makeTransactionLockQueue();
    pool.connect.mockImplementation(async () => makeClient(state, acquireLock));

    await accountService.transferIdempotently(10, 'retry-key', 1, 2, 100);
    await expect(accountService.transferIdempotently(10, 'retry-key', 1, 2, 200))
      .rejects.toMatchObject({ status: 422, code: 'IDEMPOTENCY_KEY_REUSED' });

    expect(state.transactions).toHaveLength(1);
    expect(state.accounts.get('1').balance).toBe(900n);
    expect(state.accounts.get('2').balance).toBe(600n);
  });
});
