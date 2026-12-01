CREATE TABLE instruments (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  exchange_mic TEXT NOT NULL CHECK (
    exchange_mic IN ('XNAS', 'XNYS', 'XASE', 'XKLS')
  ),
  country_code TEXT NOT NULL CHECK (
    country_code IN ('US', 'MY')
  ),
  currency TEXT NOT NULL CHECK (
    currency IN ('USD', 'MYR')
  ),
  instrument_type TEXT NOT NULL CHECK (
    instrument_type IN ('stock', 'etf')
  ),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (
    is_active IN (0, 1)
  ),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (exchange_mic, symbol)
);

-- statement-break
CREATE INDEX idx_instruments_symbol
ON instruments(symbol COLLATE NOCASE);

-- statement-break
CREATE INDEX idx_instruments_market
ON instruments(exchange_mic, currency, is_active);

-- statement-break
CREATE TABLE watchlists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (id, user_id),
  UNIQUE (user_id, name COLLATE NOCASE)
);

-- statement-break
CREATE INDEX idx_watchlists_user_created
ON watchlists(user_id, created_at);

-- statement-break
CREATE TABLE watchlist_items (
  id TEXT PRIMARY KEY,
  watchlist_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE RESTRICT,
  notes TEXT,
  added_at TEXT NOT NULL,
  FOREIGN KEY (watchlist_id, user_id)
    REFERENCES watchlists(id, user_id)
    ON DELETE CASCADE,
  UNIQUE (watchlist_id, instrument_id)
);

-- statement-break
CREATE INDEX idx_watchlist_items_user
ON watchlist_items(user_id, watchlist_id);

-- statement-break
CREATE INDEX idx_watchlist_items_instrument
ON watchlist_items(instrument_id);
