CREATE TABLE auth_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL CHECK (
    purpose IN ('email_verification', 'password_reset')
  ),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Look up outstanding tokens for a user and purpose.
-- The token hash itself is also protected by a unique constraint.
-- statement-break
CREATE INDEX idx_auth_tokens_user_purpose
ON auth_tokens(user_id, purpose);

-- Support periodic removal of expired tokens.
-- statement-break
CREATE INDEX idx_auth_tokens_expires_at
ON auth_tokens(expires_at);
