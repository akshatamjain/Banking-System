import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { UserButton } from '@clerk/clerk-react';
import { formatPaise, toPaise, useApi } from './api.js';

function ErrorMessage({ error }) {
  if (!error) return null;
  return <p className="error" role="alert">{error.message}{error.retryAfter ? ` Try again in ${error.retryAfter} seconds.` : ''}</p>;
}

function Header() {
  return <header className="topbar"><Link className="brand" to="/accounts">Northstar Bank</Link><nav><NavLink to="/accounts">Accounts</NavLink><NavLink to="/transfer">Transfer</NavLink></nav><UserButton /></header>;
}

function AccountsPage() {
  const api = useApi();
  const [accounts, setAccounts] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadAccounts = async () => {
    try { setAccounts((await api('/accounts')).accounts); setError(null); }
    catch (err) { setError(err); }
  };
  useEffect(() => { loadAccounts(); }, [api]);

  const createAccount = async () => {
    setBusy(true);
    try { await api('/accounts', { method: 'POST' }); await loadAccounts(); }
    catch (err) { setError(err); }
    finally { setBusy(false); }
  };

  return <section className="page"><div className="page-heading"><div><p className="eyebrow">Your money</p><h1>Accounts</h1></div><button onClick={createAccount} disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button></div>
    <ErrorMessage error={error} />
    {accounts.length === 0 ? <div className="empty-card">No accounts yet. Create one to get started.</div> : <div className="account-grid">{accounts.map((account) => <Link className="account-card" to={`/accounts/${account.id}`} key={account.id}><span className="account-label">Everyday account</span><strong className="balance">{formatPaise(account.balance)}</strong><span>Account number · {account.account_number}</span><span className="card-link">View account →</span></Link>)}</div>}
  </section>;
}

function MoneyForm({ title, accountId, action, onComplete }) {
  const api = useApi();
  const [amount, setAmount] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault(); setError(null); setBusy(true);
    try {
      const paise = toPaise(amount);
      await api(`/accounts/${accountId}/${action}`, { method: 'POST', body: JSON.stringify({ amount: paise }) });
      setAmount(''); await onComplete();
    } catch (err) { setError(err); }
    finally { setBusy(false); }
  };
  return <form className="panel form" onSubmit={submit}><h2>{title}</h2><label>Amount in rupees<input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="0.00" required /></label><ErrorMessage error={error} /><button disabled={busy}>{busy ? 'Processing…' : title}</button></form>;
}

function AccountDetailPage() {
  const { id } = useParams();
  const api = useApi();
  const [account, setAccount] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [error, setError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadAccount = async () => { setAccount((await api(`/accounts/${id}`)).account); };
  const loadHistory = async (nextCursor = null, append = false) => {
    const query = new URLSearchParams({ limit: '20' });
    if (nextCursor) query.set('cursor', nextCursor);
    const result = await api(`/accounts/${id}/transactions?${query}`);
    setTransactions((current) => append ? [...current, ...result.transactions] : result.transactions);
    setCursor(result.nextCursor);
  };
  const refresh = async () => {
    try { await Promise.all([loadAccount(), loadHistory()]); setError(null); }
    catch (err) { setError(err); }
  };
  useEffect(() => { refresh(); }, [id, api]);

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try { await loadHistory(cursor, true); }
    catch (err) { setError(err); }
    finally { setLoadingMore(false); }
  };

  if (!account && !error) return <section className="page"><p>Loading account…</p></section>;
  return <section className="page"><Link className="back-link" to="/accounts">← All accounts</Link><ErrorMessage error={error} />
    {account && <><div className="account-summary"><div><p className="eyebrow">Account · {account.account_number}</p><h1>{formatPaise(account.balance)}</h1><p>Available balance</p></div></div>
      <div className="form-grid"><MoneyForm title="Deposit" accountId={id} action="deposit" onComplete={refresh} /><MoneyForm title="Withdraw" accountId={id} action="withdraw" onComplete={refresh} /></div>
      <section className="panel history"><div className="section-heading"><div><p className="eyebrow">Activity</p><h2>Transactions</h2></div></div>
        {transactions.length === 0 ? <p className="muted">No transactions yet.</p> : <div className="table-wrap"><table><thead><tr><th>Type</th><th>Date</th><th>Amount</th><th>Status</th></tr></thead><tbody>{transactions.map((transaction) => <tr key={transaction.id}><td>{transaction.type}</td><td>{new Date(transaction.created_at).toLocaleString()}</td><td>{formatPaise(transaction.amount)}</td><td><span className="status">{transaction.status}</span></td></tr>)}</tbody></table></div>}
        {cursor && <button className="secondary" onClick={loadMore} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load more'}</button>}
      </section>
    </>}
  </section>;
}

function TransferPage() {
  const api = useApi();
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState([]);
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountNumber, setToAccountNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);

  useEffect(() => { api('/accounts').then(({ accounts: rows }) => { setAccounts(rows); setFromAccountId(rows[0] ? String(rows[0].id) : ''); }).catch(setError); }, [api]);

  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const paise = toPaise(amount);
      const body = { fromAccountId: Number(fromAccountId), toAccountNumber: toAccountNumber.trim(), amount: paise };
      const fingerprint = JSON.stringify(body);
      const key = pending?.fingerprint === fingerprint ? pending.key : crypto.randomUUID();
      setPending({ fingerprint, key });
      await api('/transfers', { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(body) });
      setPending(null);
      navigate('/accounts');
    } catch (err) { setError(err); }
    finally { setBusy(false); }
  };

  return <section className="page narrow"><p className="eyebrow">Move money</p><h1>Transfer</h1><form className="panel form" onSubmit={submit}>
    <label>From account<select required value={fromAccountId} onChange={(event) => setFromAccountId(event.target.value)}><option value="" disabled>Select an account</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.account_number} · {formatPaise(account.balance)}</option>)}</select></label>
    <label>Destination account number<input required value={toAccountNumber} onChange={(event) => setToAccountNumber(event.target.value)} inputMode="numeric" autoComplete="off" /></label>
    <label>Amount in rupees<input required value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="0.00" /></label>
    <ErrorMessage error={error} />
    {pending && error && <p className="muted">Retrying the same transfer will use the same request key.</p>}
    <button disabled={busy || !accounts.length}>{busy ? 'Sending…' : 'Send transfer'}</button>
  </form></section>;
}

export default function App() {
  return <div className="app-shell"><Header /><main><Routes><Route path="/" element={<Navigate to="/accounts" replace />} /><Route path="/accounts" element={<AccountsPage />} /><Route path="/accounts/:id" element={<AccountDetailPage />} /><Route path="/transfer" element={<TransferPage />} /><Route path="*" element={<Navigate to="/accounts" replace />} /></Routes></main></div>;
}
