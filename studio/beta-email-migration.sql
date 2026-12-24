CREATE TABLE IF NOT EXISTS beta_emails (
  member TEXT PRIMARY KEY REFERENCES beta_members(member) ON DELETE CASCADE,
  email_hash TEXT NOT NULL UNIQUE, verified INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS beta_email_codes (
  id TEXT PRIMARY KEY, member TEXT NOT NULL REFERENCES beta_members(member) ON DELETE CASCADE,
  email_hash TEXT NOT NULL, purpose TEXT NOT NULL, secret TEXT NOT NULL,
  expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS beta_connections (
  member TEXT PRIMARY KEY REFERENCES beta_members(member) ON DELETE CASCADE,
  sealed TEXT NOT NULL, expires INTEGER NOT NULL
);
