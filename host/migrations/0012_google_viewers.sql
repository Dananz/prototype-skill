-- Negate this id for viewers.gh_id. GitHub ids are positive. Never reuse a
-- number, even if a mapping is removed while its comments still exist.
CREATE TABLE IF NOT EXISTS google_viewers (id INTEGER PRIMARY KEY AUTOINCREMENT, subject_hash TEXT NOT NULL UNIQUE);
