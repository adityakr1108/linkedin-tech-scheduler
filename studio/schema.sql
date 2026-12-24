CREATE TABLE IF NOT EXISTS studio_auth (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  secret TEXT,
  expires INTEGER NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS studio_expiry ON studio_auth(expires);
