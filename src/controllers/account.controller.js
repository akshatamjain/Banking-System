const AppError = require('../utils/app-error');
const accountService = require('../services/account.service');

const readAccountId = (value) => {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) {
    throw new AppError(400, 'INVALID_ACCOUNT_ID', 'Account id must be a positive integer.');
  }

  return Number(value);
};

const readAmount = (value) => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Amount must be a positive integer in paise.');
  }

  return value;
};

const readHistoryLimit = (value) => {
  if (value === undefined) {
    return 20;
  }

  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new AppError(400, 'INVALID_LIMIT', 'Limit must be an integer from 1 to 100.');
  }

  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new AppError(400, 'INVALID_LIMIT', 'Limit must be an integer from 1 to 100.');
  }
  return limit;
};

const readHistoryCursor = (value) => {
  if (value === undefined) {
    return null;
  }

  try {
    if (typeof value !== 'string' || value.length > 512) {
      throw new Error('Invalid cursor length.');
    }
    const cursor = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (
      typeof cursor.createdAt !== 'string'
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(cursor.createdAt)
      || !Number.isFinite(Date.parse(cursor.createdAt))
      || typeof cursor.id !== 'string'
      || !/^\d{1,19}$/.test(cursor.id)
      || BigInt(cursor.id) < 1n
      || BigInt(cursor.id) > 9223372036854775807n
    ) {
      throw new Error('Invalid cursor fields.');
    }
    return cursor;
  } catch (err) {
    throw new AppError(400, 'INVALID_CURSOR', 'Cursor is invalid.');
  }
};

const run = (handler) => async (req, res, next) => {
  try {
    await handler(req, res);
  } catch (err) {
    next(err);
  }
};

const createAccount = run(async (req, res) => {
  const account = await accountService.createAccount(req.userId);
  res.status(201).json({ account });
});

const listAccounts = run(async (req, res) => {
  const accounts = await accountService.listAccounts(req.userId);
  res.status(200).json({ accounts });
});

const getAccount = run(async (req, res) => {
  const account = await accountService.getAccount(req.userId, readAccountId(req.params.id));
  res.status(200).json({ account });
});

const getAccountTransactions = run(async (req, res) => {
  const result = await accountService.listAccountTransactions(
    req.userId,
    readAccountId(req.params.id),
    {
      limit: readHistoryLimit(req.query.limit),
      cursor: readHistoryCursor(req.query.cursor),
    },
  );
  res.status(200).json(result);
});

const deposit = run(async (req, res) => {
  const amount = readAmount(req.body?.amount);
  const result = await accountService.deposit(req.userId, readAccountId(req.params.id), amount);
  res.status(200).json(result);
});

const withdraw = run(async (req, res) => {
  const amount = readAmount(req.body?.amount);
  const result = await accountService.withdraw(req.userId, readAccountId(req.params.id), amount);
  res.status(200).json(result);
});

module.exports = { createAccount, listAccounts, getAccount, getAccountTransactions, deposit, withdraw };
