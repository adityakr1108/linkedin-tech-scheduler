-- Run once on existing beta databases. Existing memberships stay active.
ALTER TABLE beta_members ADD COLUMN revoked_at INTEGER;
