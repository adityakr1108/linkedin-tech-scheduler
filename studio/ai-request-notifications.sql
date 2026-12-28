CREATE TABLE IF NOT EXISTS beta_ai_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member TEXT NOT NULL REFERENCES beta_ai_grants(member) ON DELETE CASCADE,
  requested_at INTEGER NOT NULL,
  UNIQUE(member,requested_at)
);

CREATE TABLE IF NOT EXISTS beta_activity (
  member TEXT NOT NULL REFERENCES beta_members(member) ON DELETE CASCADE,
  day TEXT NOT NULL,
  action TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(member,day,action)
);

CREATE TRIGGER IF NOT EXISTS beta_activity_published
AFTER UPDATE OF status ON beta_posts WHEN NEW.status='published' AND OLD.status<>'published'
BEGIN
  INSERT INTO beta_activity(member,day,action,count)
  VALUES(NEW.member,date(NEW.modified/1000,'unixepoch','+330 minutes'),'publish',1)
  ON CONFLICT(member,day,action) DO UPDATE SET count=count+1;
END;

CREATE TRIGGER IF NOT EXISTS beta_ai_notify_new
AFTER INSERT ON beta_ai_grants WHEN NEW.status='pending'
BEGIN
  INSERT INTO beta_ai_notifications(member,requested_at) VALUES(NEW.member,NEW.updated);
END;

CREATE TRIGGER IF NOT EXISTS beta_ai_notify_reopened
AFTER UPDATE ON beta_ai_grants WHEN NEW.status='pending' AND OLD.status<>'pending'
BEGIN
  INSERT INTO beta_ai_notifications(member,requested_at) VALUES(NEW.member,NEW.updated);
END;
