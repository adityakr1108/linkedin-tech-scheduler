CREATE TABLE IF NOT EXISTS beta_profiles (
  member TEXT PRIMARY KEY REFERENCES beta_members(member) ON DELETE CASCADE,
  profile_sealed TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS beta_linkedin (
  subject TEXT PRIMARY KEY,
  member TEXT UNIQUE NOT NULL REFERENCES beta_members(member) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS beta_ai_grants (
  member TEXT PRIMARY KEY REFERENCES beta_members(member) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','declined','suspended')),
  reason TEXT NOT NULL,
  allowance INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS beta_ai_usage (
  id TEXT PRIMARY KEY,
  member TEXT NOT NULL,
  month TEXT NOT NULL,
  units INTEGER NOT NULL CHECK(units > 0)
);
CREATE INDEX IF NOT EXISTS beta_ai_usage_month_member ON beta_ai_usage(month,member);
CREATE TABLE IF NOT EXISTS beta_career_facts (
  id TEXT PRIMARY KEY,
  member TEXT NOT NULL REFERENCES beta_members(member) ON DELETE CASCADE,
  body TEXT NOT NULL,
  milestone INTEGER NOT NULL CHECK(milestone IN (0,1)),
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS beta_career_facts_member ON beta_career_facts(member,created);
CREATE TABLE IF NOT EXISTS beta_used_facts (
  fact TEXT PRIMARY KEY REFERENCES beta_career_facts(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS beta_fact_drafts (
  post TEXT PRIMARY KEY REFERENCES beta_posts(id) ON DELETE CASCADE,
  fact TEXT NOT NULL REFERENCES beta_career_facts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS beta_fact_drafts_fact ON beta_fact_drafts(fact);
