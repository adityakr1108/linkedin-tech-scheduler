CREATE TABLE IF NOT EXISTS beta_ai_extra_usage (
  member TEXT NOT NULL REFERENCES beta_ai_grants(member) ON DELETE CASCADE,
  month TEXT NOT NULL,
  approved INTEGER NOT NULL DEFAULT 0 CHECK(approved BETWEEN 0 AND 20),
  requested INTEGER NOT NULL CHECK(requested BETWEEN 1 AND 20),
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','declined')),
  request_id TEXT NOT NULL UNIQUE,
  updated INTEGER NOT NULL,
  notified INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(member,month)
);
CREATE INDEX IF NOT EXISTS beta_ai_extra_usage_inbox ON beta_ai_extra_usage(month,status,updated);
