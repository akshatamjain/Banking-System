const { randomInt, createHash } = require('crypto');
const pool = require('../db/pool');
const AppError = require('../utils/app-error');

const assertValidAmount = (amount) => {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Amount must be a positive integer in paise.');
  }
};

const sortObjectKeys = (value) => {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, sortObjectKeys(value[key])]),
    );
  }
  return value;
};

const withTransaction = async (operation) => {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;
    const result = await operation(client);
    await client.query('COMMIT');
    transactionStarted = false;
    return result;
  } catch (err) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Failed to roll back database transaction:', rollbackError);
      }
    }
    throw err;
  } finally {
    client.release();
  }
};

const getAccountForUpdate = async (client, userId, accountId) => {
  // This lock makes another money request wait, so it reads the balance after this one finishes.
  const result = await client.query(
    `SELECT id, user_id, account_number, balance, created_at
     FROM accounts WHERE id = $1 AND user_id = $2 FOR UPDATE`,
    [accountId, userId],
  );
  if (result.rowCount === 0) {
    throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');
  }
  return result.rows[0];
};

const insertTransaction = async (client, { type, amount, fromAccountId = null, toAccountId = null }) => {
  const result = await client.query(
    `INSERT INTO transactions (type, amount, from_account_id, to_account_id, status)
     VALUES ($1, $2, $3, $4, 'completed')
     RETURNING id, type, amount, from_account_id, to_account_id, status, created_at`,
    [type, amount, fromAccountId, toAccountId],
  );
  return result.rows[0];
};

const insertLedgerEntry = async (client, { transactionId, accountId, direction, amount, balanceAfter }) => {
  await client.query(
    `INSERT INTO ledger_entries (transaction_id, account_id, direction, amount, balance_after)
     VALUES ($1, $2, $3, $4, $5)`,
    [transactionId, accountId, direction, amount, balanceAfter],
  );
};

const checkAccountLedgerBalance = async (client, accountId) => {
  const result = await client.query(
    `SELECT a.balance,
            COALESCE(SUM(CASE WHEN le.direction = 'credit' THEN le.amount ELSE -le.amount END), 0) AS ledger_balance
     FROM accounts a
     LEFT JOIN ledger_entries le ON le.account_id = a.id
     WHERE a.id = $1
     GROUP BY a.id`,
    [accountId],
  );

  if (result.rowCount === 0) {
    throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');
  }

  const { balance, ledger_balance: ledgerBalance } = result.rows[0];
  if (BigInt(balance) !== BigInt(ledgerBalance)) {
    throw new AppError(500, 'LEDGER_BALANCE_MISMATCH', 'Account balance does not match its ledger.');
  }

  return true;
};

const createAccount = async (userId) => {
  // Retry rare account number collisions; the unique constraint remains authoritative.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const accountNumber = String(randomInt(100000000000, 1000000000000));

    try {
      const result = await pool.query(
        `INSERT INTO accounts (user_id, account_number)
         VALUES ($1, $2)
         RETURNING id, user_id, account_number, balance, created_at`,
        [userId, accountNumber],
      );
      return result.rows[0];
    } catch (err) {
      if (err.code === '23503') {
        throw new AppError(404, 'USER_NOT_FOUND', 'The supplied user does not exist.');
      }
      if (err.code !== '23505' || err.constraint !== 'accounts_account_number_key') {
        throw err;
      }
    }
  }

  throw new AppError(503, 'ACCOUNT_NUMBER_UNAVAILABLE', 'Could not generate a unique account number.');
};

const listAccounts = async (userId) => {
  const result = await pool.query(
    `SELECT id, user_id, account_number, balance, created_at
     FROM accounts WHERE user_id = $1 ORDER BY id`,
    [userId],
  );
  return result.rows;
};

const getAccount = async (userId, accountId) => {
  const result = await pool.query(
    `SELECT id, user_id, account_number, balance, created_at
     FROM accounts WHERE id = $1 AND user_id = $2`,
    [accountId, userId],
  );
  if (result.rowCount === 0) {
    throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');
  }
  return result.rows[0];
};

const listAccountTransactions = async (userId, accountId, { limit, cursor }) => {
  await getAccount(userId, accountId);

  const result = await pool.query(
    `SELECT t.id, t.type, t.amount, t.from_account_id, t.to_account_id, t.status, t.created_at,
            to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at
     FROM transactions t
     WHERE (t.from_account_id = $1 OR t.to_account_id = $1)
       AND ($2::timestamptz IS NULL OR (t.created_at, t.id) < ($2::timestamptz, $3::bigint))
     ORDER BY t.created_at DESC, t.id DESC
     LIMIT $4`,
    [accountId, cursor?.createdAt ?? null, cursor?.id ?? null, limit + 1],
  );

  const hasMore = result.rows.length > limit;
  const pageRows = result.rows.slice(0, limit);
  const transactions = pageRows.map(({ cursor_created_at: ignored, ...transaction }) => transaction);
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && lastRow
    ? Buffer.from(JSON.stringify({
      createdAt: lastRow.cursor_created_at,
      id: String(lastRow.id),
    })).toString('base64url')
    : null;

  return { transactions, nextCursor };
};

const deposit = async (userId, accountId, amount) => {
  assertValidAmount(amount);

  return withTransaction(async (client) => {
    const account = await getAccountForUpdate(client, userId, accountId);
    const updated = await client.query(
      `UPDATE accounts SET balance = balance + $1 WHERE id = $2
       RETURNING id, user_id, account_number, balance, created_at`,
      [amount, accountId],
    );
    const transaction = await insertTransaction(client, { type: 'deposit', amount, toAccountId: accountId });

    await insertLedgerEntry(client, {
      transactionId: transaction.id,
      accountId,
      direction: 'credit',
      amount,
      balanceAfter: updated.rows[0].balance,
    });
    await checkAccountLedgerBalance(client, accountId);

    return { account: updated.rows[0], transaction };
  });
};

const withdraw = async (userId, accountId, amount) => {
  assertValidAmount(amount);

  return withTransaction(async (client) => {
    const account = await getAccountForUpdate(client, userId, accountId);
    if (BigInt(account.balance) < BigInt(amount)) {
      throw new AppError(409, 'INSUFFICIENT_FUNDS', 'The account has insufficient funds.');
    }

    const updated = await client.query(
      `UPDATE accounts SET balance = balance - $1 WHERE id = $2
       RETURNING id, user_id, account_number, balance, created_at`,
      [amount, accountId],
    );
    const transaction = await insertTransaction(client, { type: 'withdrawal', amount, fromAccountId: accountId });

    await insertLedgerEntry(client, {
      transactionId: transaction.id,
      accountId,
      direction: 'debit',
      amount,
      balanceAfter: updated.rows[0].balance,
    });
    await checkAccountLedgerBalance(client, accountId);

    return { account: updated.rows[0], transaction };
  });
};

const performTransfer = async (client, userId, fromAccountId, toAccountId, amount, toAccountNumber = null) => {
  assertValidAmount(amount);
  if (toAccountNumber !== null) {
    const destinationResult = await client.query(
      'SELECT id FROM accounts WHERE account_number = $1',
      [toAccountNumber],
    );
    if (destinationResult.rowCount === 0) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');
    }
    toAccountId = destinationResult.rows[0].id;
  }
  if (String(fromAccountId) === String(toAccountId)) {
    throw new AppError(400, 'SAME_ACCOUNT_TRANSFER', 'Source and destination accounts must be different.');
  }

  // Lock the lower ID first every time, so opposite transfers do not wait on each other in a cycle.
  const locked = await client.query(
    `SELECT id, user_id, balance FROM accounts
     WHERE id = $1 OR id = $2 ORDER BY id FOR UPDATE`,
    [fromAccountId, toAccountId],
  );
  const source = locked.rows.find((account) => String(account.id) === String(fromAccountId));
  const destination = locked.rows.find((account) => String(account.id) === String(toAccountId));

  if (!source || String(source.user_id) !== String(userId) || !destination) {
    throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');
  }
  if (BigInt(source.balance) < BigInt(amount)) {
    throw new AppError(409, 'INSUFFICIENT_FUNDS', 'The account has insufficient funds.');
  }

  const debited = await client.query(
    `UPDATE accounts SET balance = balance - $1 WHERE id = $2
     RETURNING id, user_id, account_number, balance, created_at`,
    [amount, fromAccountId],
  );
  const credited = await client.query(
    `UPDATE accounts SET balance = balance + $1 WHERE id = $2
     RETURNING id, user_id, account_number, balance, created_at`,
    [amount, toAccountId],
  );
  const transaction = await insertTransaction(client, {
    type: 'transfer', amount, fromAccountId, toAccountId,
  });

  await insertLedgerEntry(client, {
    transactionId: transaction.id,
    accountId: fromAccountId,
    direction: 'debit',
    amount,
    balanceAfter: debited.rows[0].balance,
  });
  await insertLedgerEntry(client, {
    transactionId: transaction.id,
    accountId: toAccountId,
    direction: 'credit',
    amount,
    balanceAfter: credited.rows[0].balance,
  });

  await checkAccountLedgerBalance(client, fromAccountId);
  await checkAccountLedgerBalance(client, toAccountId);

  return { transaction, fromAccount: debited.rows[0], toAccount: credited.rows[0] };
};

const transfer = async (userId, fromAccountId, toAccountId, amount) => withTransaction(
  (client) => performTransfer(client, userId, fromAccountId, toAccountId, amount),
);

const transferIdempotently = async (
  userId,
  key,
  fromAccountId,
  toAccountId,
  amount,
  requestBody = { fromAccountId, toAccountId, amount },
  toAccountNumber = null,
) => {
  if (typeof key !== 'string' || key.trim() === '' || key.length > 255) {
    throw new AppError(400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key must contain 1 to 255 characters.');
  }

  const requestHash = createHash('sha256')
    .update(JSON.stringify(sortObjectKeys(requestBody)))
    .digest('hex');

  return withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO idempotency_keys (key, user_id, request_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (key, user_id) DO NOTHING
       RETURNING key`,
      [key, userId, requestHash],
    );

    if (inserted.rowCount === 0) {
      const existing = await client.query(
        `SELECT request_hash, response_status, response_body
         FROM idempotency_keys WHERE key = $1 AND user_id = $2 FOR UPDATE`,
        [key, userId],
      );
      const savedResponse = existing.rows[0];

      if (!savedResponse) {
        throw new AppError(409, 'IDEMPOTENCY_RETRY', 'Could not read the saved request. Please retry.');
      }
      if (savedResponse.request_hash !== requestHash) {
        throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
      }
      if (savedResponse.response_status === null || savedResponse.response_body === null) {
        throw new AppError(409, 'IDEMPOTENCY_IN_PROGRESS', 'A request with this Idempotency-Key is still in progress.');
      }

      return {
        status: savedResponse.response_status,
        body: savedResponse.response_body,
        replayed: true,
      };
    }

    const body = await performTransfer(client, userId, fromAccountId, toAccountId, amount, toAccountNumber);
    await client.query(
      `UPDATE idempotency_keys SET response_status = $3, response_body = $4::jsonb
       WHERE key = $1 AND user_id = $2`,
      [key, userId, 201, JSON.stringify(body)],
    );

    return { status: 201, body, replayed: false };
  });
};

module.exports = {
  createAccount,
  listAccounts,
  getAccount,
  listAccountTransactions,
  deposit,
  withdraw,
  transfer,
  transferIdempotently,
  checkAccountLedgerBalance,
};
