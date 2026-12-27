PRAGMA foreign_keys=ON;
CREATE TABLE accounts (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, token TEXT NOT NULL, deploy_token TEXT,
 quota INTEGER NOT NULL DEFAULT 100000, enabled INTEGER NOT NULL DEFAULT 1,
 synced_at INTEGER, attempted_at INTEGER DEFAULT 0, error TEXT, analytics_error TEXT,
 requests INTEGER, errors INTEGER, metrics_day TEXT, alerted_level INTEGER DEFAULT 0,
 created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE workers (
 account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, name TEXT NOT NULL,
 modified TEXT, endpoint TEXT, status TEXT NOT NULL DEFAULT 'unknown',
 latency INTEGER, http_status INTEGER, checked_at INTEGER, failures INTEGER DEFAULT 0,
 alerted INTEGER DEFAULT 0, requests INTEGER, errors INTEGER, metrics_day TEXT,
 PRIMARY KEY(account_id,name)
);
CREATE INDEX health_queue ON workers(checked_at);
CREATE TABLE events (
 id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER DEFAULT (unixepoch()), level TEXT NOT NULL,
 account_id TEXT, worker TEXT, message TEXT NOT NULL
);
CREATE INDEX events_ts ON events(ts);
CREATE TABLE login_limits (ip TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE locks (name TEXT PRIMARY KEY, until INTEGER NOT NULL, owner TEXT NOT NULL);
