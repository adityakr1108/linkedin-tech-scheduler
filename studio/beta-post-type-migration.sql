-- Run once on an existing beta database without a topic column.
ALTER TABLE beta_posts ADD COLUMN topic TEXT NOT NULL DEFAULT 'knowledge';
