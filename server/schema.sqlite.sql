CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  plan_until TEXT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  device_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_used TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS entries (
  user_id INTEGER NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated TEXT NOT NULL,
  deleted_at TEXT NULL,
  seq INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS entries_seq ON entries (user_id, seq);
CREATE TABLE IF NOT EXISTS attempts (k TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attempts_k ON attempts (k, at);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  plan TEXT NOT NULL,
  period TEXT NOT NULL,
  amount INTEGER NOT NULL,
  authority TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  ref_id TEXT NULL,
  created_at TEXT NOT NULL,
  paid_at TEXT NULL
);
CREATE INDEX IF NOT EXISTS payments_user ON payments (user_id);
