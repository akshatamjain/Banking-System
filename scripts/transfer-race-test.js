const API_BASE_URL = (process.env.API_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const SESSION_TOKEN = process.env.CLERK_SESSION_TOKEN;

const positiveInteger = (value, fallback, name) => {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
};

const TRANSFER_PAIRS = positiveInteger(process.env.TRANSFER_PAIRS, 25, 'TRANSFER_PAIRS');
const TRANSFER_AMOUNT = positiveInteger(process.env.TRANSFER_AMOUNT_PAISE, 100, 'TRANSFER_AMOUNT_PAISE');
const INITIAL_BALANCE = (TRANSFER_PAIRS * TRANSFER_AMOUNT) + TRANSFER_AMOUNT;

const apiRequest = async (path, { method = 'GET', body, idempotencyKey } = {}) => {
  const headers = { Authorization: `Bearer ${SESSION_TOKEN}` };
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const responseBody = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body: responseBody };
};

const requireSuccess = (response, action) => {
  if (!response.ok) {
    throw new Error(`${action} failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response.body;
};

const main = async () => {
  if (!SESSION_TOKEN) {
    throw new Error('Set CLERK_SESSION_TOKEN to an authenticated Clerk session token.');
  }

  const accountA = requireSuccess(await apiRequest('/accounts', { method: 'POST', body: {} }), 'Create account A').account;
  const accountB = requireSuccess(await apiRequest('/accounts', { method: 'POST', body: {} }), 'Create account B').account;

  requireSuccess(
    await apiRequest(`/accounts/${accountA.id}/deposit`, {
      method: 'POST',
      body: { amount: INITIAL_BALANCE },
    }),
    'Fund account A',
  );
  requireSuccess(
    await apiRequest(`/accounts/${accountB.id}/deposit`, {
      method: 'POST',
      body: { amount: INITIAL_BALANCE },
    }),
    'Fund account B',
  );

  const transfers = Array.from({ length: TRANSFER_PAIRS }, (_, index) => [
    { fromAccountId: accountA.id, toAccountId: accountB.id },
    { fromAccountId: accountB.id, toAccountId: accountA.id },
  ]).flat();

  const results = await Promise.allSettled(transfers.map((transfer, index) => apiRequest('/transfers', {
    method: 'POST',
    body: { ...transfer, amount: TRANSFER_AMOUNT },
    idempotencyKey: `transfer-race-${Date.now()}-${index}`,
  })));
  const succeeded = results.filter((result) => result.status === 'fulfilled' && result.value.ok).length;
  const failed = results.length - succeeded;
  const finalA = requireSuccess(await apiRequest(`/accounts/${accountA.id}`), 'Read account A').account;
  const finalB = requireSuccess(await apiRequest(`/accounts/${accountB.id}`), 'Read account B').account;

  console.log(`Opposing transfers completed: ${succeeded} / ${results.length}`);
  console.log(`Failed or errored requests: ${failed}`);
  console.log(`Account A final balance: ${finalA.balance} paise`);
  console.log(`Account B final balance: ${finalB.balance} paise`);
  console.log(`Expected balance per account: ${INITIAL_BALANCE} paise`);
};

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
