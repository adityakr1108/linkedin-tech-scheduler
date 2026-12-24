-- Additive migration. No row means the existing owner defaults or an inactive member.
CREATE TABLE IF NOT EXISTS owner_schedules (
  member TEXT PRIMARY KEY, plan TEXT NOT NULL, revision TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS beta_schedules (
  member TEXT PRIMARY KEY REFERENCES beta_members(member) ON DELETE CASCADE,
  plan TEXT NOT NULL, revision TEXT NOT NULL, last_day TEXT, outcome TEXT
);
