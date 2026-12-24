-- Separate tables keep member drafts out of the owner review and publishing APIs.
CREATE TABLE IF NOT EXISTS beta_invites (
  id TEXT PRIMARY KEY, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS beta_oauth (
  id TEXT PRIMARY KEY, invite TEXT, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS beta_members (
  member TEXT PRIMARY KEY, joined INTEGER NOT NULL, consent INTEGER NOT NULL, admission TEXT UNIQUE NOT NULL,
  revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS beta_sessions (
  id TEXT PRIMARY KEY, member TEXT NOT NULL REFERENCES beta_members(member) ON DELETE CASCADE,
  sealed TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS beta_sessions_member ON beta_sessions(member);
-- The directory never needs the encrypted OAuth session payload.
CREATE TABLE IF NOT EXISTS beta_directory (
  member TEXT PRIMARY KEY REFERENCES beta_members(member) ON DELETE CASCADE,
  display_name TEXT NOT NULL, last_seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS beta_posts (
  id TEXT PRIMARY KEY, member TEXT NOT NULL REFERENCES beta_members(member) ON DELETE CASCADE,
  day TEXT NOT NULL, body TEXT NOT NULL, mode TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT 'knowledge', visual_plan TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','sending','published','unconfirmed')),
  modified INTEGER NOT NULL, UNIQUE(member,day)
);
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
