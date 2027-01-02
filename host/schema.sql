-- The host's D1 schema. Safe to run again: every statement is IF NOT EXISTS. A deployed host is made
-- by host/migrations instead, which must end in the same schema (see its README).
-- The shots tables live in their own database and are added with the comments task.
-- A database made by an older schema is brought up to this one by the Worker itself (host/lib/upgrade.mjs:
-- SQLite has no ADD COLUMN IF NOT EXISTS), so nothing here may name a column added since phase 0
-- outside its own CREATE TABLE: on an old database that statement would fail and stop the file.
CREATE TABLE IF NOT EXISTS owners   (id TEXT PRIMARY KEY, name TEXT NOT NULL, notify_url TEXT,
                       created_at INTEGER NOT NULL,
                       gh_id INTEGER, gh_login TEXT,  -- the owner's GitHub identity, from the claim sign-in; a new share needs it
                       gh_name TEXT, gh_avatar TEXT,
                       role TEXT NOT NULL DEFAULT 'user',      -- 'user' or 'admin' (approves, bans, takes down)
                       status TEXT NOT NULL DEFAULT 'active'); -- 'active', 'pending' (waits for approval) or 'banned'
CREATE TABLE IF NOT EXISTS owner_tokens (sha256 TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owners(id),
                       device TEXT NOT NULL,          -- "Mac Studio", "M4": one token per machine
                       created_at INTEGER NOT NULL, last_used_at INTEGER, revoked_at INTEGER,
                       expires_at INTEGER);           -- a year after its last use, slid at most daily; NULL: never (older tokens)
CREATE TABLE IF NOT EXISTS ids      (id TEXT PRIMARY KEY,           -- one id space for shares and links, never reused
                       kind TEXT NOT NULL CHECK (kind IN ('share','link')),
                       reserved_by TEXT REFERENCES owners(id), reserved_until INTEGER);
CREATE TABLE IF NOT EXISTS shares   (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owners(id),
                       session TEXT NOT NULL, project_label TEXT NOT NULL, title TEXT NOT NULL,
                       scope TEXT NOT NULL,            -- JSON: [{proto, variants:[…]}], start route
                       version INTEGER NOT NULL, bytes INTEGER NOT NULL, lang TEXT NOT NULL,
                       pw_salt TEXT, pw_check TEXT, pw_epoch INTEGER NOT NULL DEFAULT 0,
                       comments INTEGER NOT NULL DEFAULT 1, others_visible INTEGER NOT NULL DEFAULT 1,
                       votes INTEGER NOT NULL DEFAULT 0, blind INTEGER NOT NULL DEFAULT 0,
                       note TEXT, expires_at INTEGER, created_at INTEGER NOT NULL,
                       updated_at INTEGER NOT NULL,
                       deleted_at INTEGER,            -- a tombstone: "This link was removed"
                       html_key TEXT,                 -- the live version's KV key; NULL: html:<id>:<version>
                       message TEXT,                  -- the owner's words for viewers, at most 280 characters
                       card_key TEXT,                 -- the preview card's KV key; NULL: none of its own
                       purged_at INTEGER,             -- expired 30 days: the page and card are gone, the row and comments stay
                       disabled_at INTEGER);          -- turned off by its owner: viewers are refused, the page and comments stay
CREATE TABLE IF NOT EXISTS links    (id TEXT PRIMARY KEY, share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
                       kind TEXT NOT NULL CHECK (kind IN ('open','person')), name TEXT,
                       revoked_at INTEGER, created_at INTEGER NOT NULL, last_seen_at INTEGER);
CREATE TABLE IF NOT EXISTS comments (id TEXT NOT NULL,               -- the viewer's own UUID (format checked): retries are idempotent
                       share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
                       link_id TEXT NOT NULL,          -- '' for the open link (person links come in phase 2)
                       viewer TEXT NOT NULL,           -- gh:<viewer id> (legacy key)
                       verified INTEGER NOT NULL,      -- 1: every commenter signs in
                       version INTEGER NOT NULL,       -- the share version the viewer saw
                       route TEXT NOT NULL,            -- the same as variant
                       body TEXT NOT NULL,             -- the viewer's words, plain text, at most 4000 characters; '' once deleted
                       gh_id INTEGER,                  -- viewers.gh_id of the author
                       variant TEXT,                   -- slug/LETTER, one of the share's variants
                       details TEXT,
                       target TEXT,                    -- JSON { src?, component?, path?, x, y, view: { size, w, h } }, NULL for the whole design
                       re TEXT,                        -- id of the comment this follows up
                       status TEXT NOT NULL DEFAULT 'new'
                         CHECK (status IN ('new','sent','working','done','dismissed')),
                       taken_by TEXT,                  -- session that sent it to Claude
                       owner_reply TEXT,               -- the owner's own words; Claude's replies never come here
                       owner_reply_at INTEGER,
                       hidden INTEGER NOT NULL DEFAULT 0, -- hidden from viewers by the owner
                       deleted INTEGER NOT NULL DEFAULT 0, -- deleted by its author while new: body and target are emptied
                       withdrawn INTEGER NOT NULL DEFAULT 0, -- taken off the link by its author once sent; the owner's unhide leaves it off
                       done_in INTEGER,
                       created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
                       PRIMARY KEY (share_id, id));
CREATE INDEX IF NOT EXISTS comments_owner_poll ON comments (share_id, updated_at);
CREATE TABLE IF NOT EXISTS viewers  (gh_id INTEGER PRIMARY KEY,   -- positive GitHub id or negative google_viewers.id
                       login TEXT NOT NULL, name TEXT, avatar TEXT, seen_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS caps     (what TEXT NOT NULL,            -- 'gh:<id>' (per hour) or 'share:<id>' (per day)
                       slot INTEGER NOT NULL,          -- the hour or day number since the epoch
                       n INTEGER NOT NULL, PRIMARY KEY (what, slot));
CREATE TABLE IF NOT EXISTS tickets  (nonce TEXT PRIMARY KEY,         -- a sign-in ticket's nonce, once used: a ticket works once
                       exp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS votes    (share_id TEXT NOT NULL, link_id TEXT NOT NULL, viewer TEXT NOT NULL,
                       route TEXT NOT NULL, created_at INTEGER NOT NULL,
                       PRIMARY KEY (share_id, link_id, viewer));
CREATE TABLE IF NOT EXISTS views    (share_id TEXT NOT NULL, link_id TEXT NOT NULL, day TEXT NOT NULL,
                       n INTEGER NOT NULL, PRIMARY KEY (share_id, link_id, day));
CREATE TABLE IF NOT EXISTS budget   (day TEXT NOT NULL, what TEXT NOT NULL, n INTEGER NOT NULL,
                       PRIMARY KEY (day, what));      -- the host's own count of KV writes, D1 writes
CREATE TABLE IF NOT EXISTS presence (share_id TEXT NOT NULL,      -- a signed-in viewer on a link, upserted at most once a minute
                       gh_id INTEGER NOT NULL,         -- viewers.gh_id
                       route TEXT,                     -- what they were looking at, slug/LETTER
                       at INTEGER NOT NULL,            -- their last ping; "now" is within 2 minutes
                       PRIMARY KEY (share_id, gh_id));
CREATE TABLE IF NOT EXISTS kv_trash (key TEXT PRIMARY KEY,           -- a KV key whose delete waits for a day with budget left
                       at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta     (k TEXT PRIMARY KEY,             -- 'owner_id': the owner setup made, the first admin
                       v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS signins  (code TEXT PRIMARY KEY,          -- the short id in the sign-in URL
                       poll TEXT NOT NULL,             -- SHA-256 of the poll secret only the client holds
                       device TEXT NOT NULL,           -- the token's device name, once minted
                       words TEXT,                     -- the code the Mac shows and the confirm page repeats, ABCD-EFGH
                       exp INTEGER NOT NULL,           -- 10 minutes after the start
                       gh_id INTEGER, owner_id TEXT,   -- who signed in, once GitHub sent them back
                       done_at INTEGER,
                       loopback TEXT,                  -- "<port>/<key>": the temporary address on the machine that asked
                       proof TEXT);                    -- SHA-256 of the one-time secret sent to that address
CREATE TABLE IF NOT EXISTS reports  (id TEXT PRIMARY KEY, share_id TEXT NOT NULL,
                       reason TEXT NOT NULL,           -- the viewer's words, at most 500 characters
                       gh_id INTEGER,                  -- the viewer, when signed in on the link
                       created_at INTEGER NOT NULL,
                       source TEXT);                   -- 'viewer' or 'auto' (the upload's scan); none from before 0007 is a viewer's
CREATE TABLE IF NOT EXISTS offers   (origin_id TEXT NOT NULL,        -- the link it is a version of
                       share_id TEXT NOT NULL,         -- the forker's own link
                       owner_id TEXT NOT NULL,         -- who offered it: the owner of share_id
                       base_version INTEGER,           -- the origin's version it was forked from
                       changed TEXT,                   -- JSON: what differs from that version, ["A", "D (new)"]
                       created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
                       dismissed_at INTEGER,           -- waved away by the origin's owner; offered again, it comes back
                       PRIMARY KEY (origin_id, share_id));
-- Negate this id for viewers.gh_id. GitHub ids are positive. Never reuse a
-- number, even if a mapping is removed while its comments still exist.
CREATE TABLE IF NOT EXISTS google_viewers (id INTEGER PRIMARY KEY AUTOINCREMENT, subject_hash TEXT NOT NULL UNIQUE);

CREATE TABLE IF NOT EXISTS comment_images (
  share_id TEXT NOT NULL, comment_id TEXT NOT NULL, position INTEGER NOT NULL, image TEXT NOT NULL,
  PRIMARY KEY (share_id, comment_id, position)
);
