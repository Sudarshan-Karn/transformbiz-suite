-- Cloudflare D1 (SQLite). Run once: npx wrangler d1 execute tb-licenses --remote --file=schema.d1.sql
CREATE TABLE IF NOT EXISTS licenses (
  key         TEXT PRIMARY KEY,
  mark        TEXT NOT NULL UNIQUE,
  buyer_name  TEXT,
  buyer_email TEXT,
  business    TEXT,
  order_ref   TEXT,
  apps        TEXT NOT NULL DEFAULT '["*"]',  -- JSON list of app folders, or ["*"]
  domains     TEXT NOT NULL DEFAULT '[]',     -- JSON list of web addresses it is bound to
  max_domains INTEGER NOT NULL DEFAULT 2,
  status      TEXT NOT NULL DEFAULT 'active', -- active | revoked
  notes       TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS licenses_order ON licenses (order_ref);

CREATE TABLE IF NOT EXISTS license_events (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  key     TEXT NOT NULL,
  domain  TEXT NOT NULL,
  app     TEXT NOT NULL,
  result  TEXT NOT NULL,  -- ok | activated | invalid | revoked | wrong_domain | app_not_licensed (+ "mark of another copy")
  build   TEXT,           -- the mark the copy carries
  country TEXT,
  at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS license_events_key ON license_events (key, at);
