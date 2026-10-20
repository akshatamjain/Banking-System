const API_BASE_URL = (process.env.API_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const SESSION_TOKEN = process.env.CLERK_SESSION_TOKEN;
const WITHDRAWAL_COUNT = 20;
const WITHDRAWAL_AMOUNT = 100;

const apiRequest = async (path, { method = 'GET', body } = {}) => {
  const headers = { Authorization: `Bearer ${SESSION_TOKEN}` };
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

  const { account } = requireSuccess(
    await apiRequest('/accounts', { method: 'POST', body: {} }),
    'Account creation',
  );
  requireSuccess(
    await apiRequest(`/accounts/${account.id}/deposit`, {
      method: 'POST',
      body: { amount: 1000 },
    }),
    'Initial deposit',
  );

  const attempts = await Promise.allSettled(
    Array.from({ length: WITHDRAWAL_COUNT }, () => apiRequest(`/accounts/${account.id}/withdraw`, {
      method: 'POST',
      body: { amount: WITHDRAWAL_AMOUNT },
    })),
  );
  const succeeded = attempts.filter((result) => result.status === 'fulfilled' && result.value.ok).length;
  const finalAccount = requireSuccess(await apiRequest(`/accounts/${account.id}`), 'Balance lookup').account;

  console.log(`Account ID: ${account.id}`);
  console.log(`Withdrawals succeeded: ${succeeded} / ${WITHDRAWAL_COUNT}`);
  console.log(`Final balance: ${finalAccount.balance} paise`);
  console.log(`Failed or errored requests: ${WITHDRAWAL_COUNT - succeeded}`);
};

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
