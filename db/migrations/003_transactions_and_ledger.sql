CREATE TABLE transactions (
  id BIGSERIAL PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('opening_balance', 'deposit', 'withdrawal', 'transfer')),
  amount BIGINT NOT NULL CHECK (amount > 0),
  from_account_id BIGINT REFERENCES accounts(id) ON DELETE RESTRICT,
  to_account_id BIGINT REFERENCES accounts(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (type = 'deposit' AND from_account_id IS NULL AND to_account_id IS NOT NULL)
    OR (type = 'withdrawal' AND from_account_id IS NOT NULL AND to_account_id IS NULL)
    OR (type = 'opening_balance' AND from_account_id IS NULL AND to_account_id IS NOT NULL)
    OR (type = 'transfer' AND from_account_id IS NOT NULL AND to_account_id IS NOT NULL AND from_account_id <> to_account_id)
  )
);

CREATE TABLE ledger_entries (
  id BIGSERIAL PRIMARY KEY,
  transaction_id BIGINT NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount BIGINT NOT NULL CHECK (amount > 0),
  balance_after BIGINT NOT NULL CHECK (balance_after >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX transactions_from_account_id_idx ON transactions(from_account_id);
CREATE INDEX transactions_to_account_id_idx ON transactions(to_account_id);
CREATE INDEX ledger_entries_account_id_idx ON ledger_entries(account_id);
CREATE INDEX ledger_entries_transaction_id_idx ON ledger_entries(transaction_id);

CREATE FUNCTION reject_ledger_entry_mutation() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entries_reject_update_delete
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION reject_ledger_entry_mutation();

CREATE TRIGGER ledger_entries_reject_truncate
  BEFORE TRUNCATE ON ledger_entries
  FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_entry_mutation();

WITH opening_transactions AS (
  INSERT INTO transactions (type, amount, to_account_id, status)
  SELECT 'opening_balance', balance, id, 'completed'
  FROM accounts
  WHERE balance > 0
  RETURNING id, to_account_id, amount
)
INSERT INTO ledger_entries (transaction_id, account_id, direction, amount, balance_after)
SELECT id, to_account_id, 'credit', amount, amount
FROM opening_transactions;
