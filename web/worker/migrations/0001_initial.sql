-- D1 schema baseline. Keep future schema changes in a new numbered migration.
CREATE TABLE IF NOT EXISTS journal_users (
  username TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS revoked_sessions (
  signature TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS journal_records (
  username TEXT NOT NULL,
  id TEXT NOT NULL,
  day TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  payload TEXT NOT NULL,
  PRIMARY KEY (username, id)
);

CREATE INDEX IF NOT EXISTS idx_journal_records_user_day
  ON journal_records (username, day);

CREATE TABLE IF NOT EXISTS journal_settings (
  username TEXT NOT NULL,
  key TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (username, key)
);
