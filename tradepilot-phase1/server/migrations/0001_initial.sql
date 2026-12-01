CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin', 'super_admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'pending_verification')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- statement-break
CREATE TABLE user_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  base_currency TEXT NOT NULL DEFAULT 'USD' CHECK (base_currency IN ('USD', 'MYR')),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kuala_Lumpur',
  theme TEXT NOT NULL DEFAULT 'dark',
  risk_limit_percent REAL NOT NULL DEFAULT 1.0,
  updated_at TEXT NOT NULL
);

-- statement-break
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL
);

-- statement-break
CREATE INDEX idx_sessions_user_id ON sessions(user_id);

-- statement-break
CREATE TABLE portfolios (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  base_currency TEXT NOT NULL DEFAULT 'USD' CHECK (base_currency IN ('USD', 'MYR')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- statement-break
CREATE INDEX idx_portfolios_user_id_created ON portfolios(user_id, created_at);

-- statement-break
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL
);

-- statement-break
CREATE INDEX idx_audit_logs_user_created ON audit_logs(user_id, created_at);
