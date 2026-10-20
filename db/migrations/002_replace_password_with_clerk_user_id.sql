ALTER TABLE users DROP COLUMN password_hash;
ALTER TABLE users ADD COLUMN clerk_user_id TEXT;
ALTER TABLE users ADD CONSTRAINT users_clerk_user_id_key UNIQUE (clerk_user_id);
