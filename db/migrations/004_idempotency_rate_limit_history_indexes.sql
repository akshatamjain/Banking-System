CREATE TABLE idempotency_keys (
  key TEXT NOT NULL,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_hash CHAR(64) NOT NULL,
  response_status INTEGER,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT idempotency_keys_key_user_id_unique UNIQUE (key, user_id),
  CHECK ((response_status IS NULL) = (response_body IS NULL))
);

CREATE TABLE rate_limit_buckets (
  key TEXT PRIMARY KEY,
  tokens DOUBLE PRECISION NOT NULL CHECK (tokens >= 0),
  last_refill_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX transactions_from_account_history_idx
  ON transactions (from_account_id, created_at DESC, id DESC);
CREATE INDEX transactions_to_account_history_idx
  ON transactions (to_account_id, created_at DESC, id DESC);
CREATE INDEX ledger_entries_account_balance_idx
  ON ledger_entries (account_id, direction) INCLUDE (amount);
