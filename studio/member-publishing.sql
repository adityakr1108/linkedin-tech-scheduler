-- Apply once to the Studio D1 database before deploying scheduled member posts.
CREATE TABLE IF NOT EXISTS beta_publications (
  post TEXT PRIMARY KEY REFERENCES beta_posts(id) ON DELETE CASCADE,
  member TEXT NOT NULL REFERENCES beta_members(member) ON DELETE CASCADE,
  version INTEGER NOT NULL, publish_at INTEGER NOT NULL, visual TEXT NOT NULL, failure TEXT
);
CREATE INDEX IF NOT EXISTS beta_publications_due ON beta_publications(publish_at);
CREATE TRIGGER IF NOT EXISTS beta_publication_invalidate
AFTER UPDATE OF version ON beta_posts
BEGIN
  DELETE FROM beta_publications WHERE post=NEW.id;
END;
