const AppError = require('../utils/app-error');
const accountService = require('../services/account.service');

const readPositiveInteger = (value, fieldName) => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new AppError(400, 'INVALID_TRANSFER_INPUT', `${fieldName} must be a positive integer.`);
  }
  return value;
};

const readAccountId = (value, fieldName) => {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return readPositiveInteger(parsed, fieldName);
};

const createTransfer = async (req, res, next) => {
  try {
    const fromAccountId = readAccountId(req.body?.fromAccountId, 'fromAccountId');
    const hasDestinationId = req.body?.toAccountId !== undefined;
    const hasDestinationNumber = req.body?.toAccountNumber !== undefined;
    if (hasDestinationId === hasDestinationNumber) {
      throw new AppError(400, 'INVALID_TRANSFER_INPUT', 'Provide exactly one of toAccountId or toAccountNumber.');
    }
    const toAccountId = hasDestinationId
      ? readAccountId(req.body.toAccountId, 'toAccountId')
      : null;
    const toAccountNumber = hasDestinationNumber ? req.body.toAccountNumber : null;
    if (toAccountNumber !== null && (typeof toAccountNumber !== 'string' || !/^\d{1,20}$/.test(toAccountNumber))) {
      throw new AppError(400, 'INVALID_TRANSFER_INPUT', 'toAccountNumber must be a valid account number.');
    }
    const amount = readPositiveInteger(req.body?.amount, 'amount');
    const idempotencyKey = req.get('Idempotency-Key');
    const result = await accountService.transferIdempotently(
      req.userId,
      idempotencyKey,
      fromAccountId,
      toAccountId,
      amount,
      req.body,
      toAccountNumber,
    );
    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
};

module.exports = { createTransfer };
