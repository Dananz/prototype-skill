-- Metadata travels with the thread. Fetch each picture only when opening the discussion.
ALTER TABLE comments ADD COLUMN details TEXT;
CREATE TABLE IF NOT EXISTS comment_images (
  share_id TEXT NOT NULL, comment_id TEXT NOT NULL, position INTEGER NOT NULL, image TEXT NOT NULL,
  PRIMARY KEY (share_id, comment_id, position)
);
