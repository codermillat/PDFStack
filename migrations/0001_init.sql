CREATE TABLE IF NOT EXISTS users (
  chat_id      INTEGER PRIMARY KEY,
  is_pro       INTEGER NOT NULL DEFAULT 0,
  pro_until    INTEGER,
  charge_id    TEXT,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS usage (
  chat_id      INTEGER NOT NULL,
  day          TEXT    NOT NULL,
  pdf_count    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chat_id, day)
);

CREATE TABLE IF NOT EXISTS pending_pages (
  chat_id      INTEGER NOT NULL,
  seq          INTEGER NOT NULL,
  file_id      TEXT    NOT NULL,
  added_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (chat_id, seq)
);

CREATE TABLE IF NOT EXISTS updates (
  update_id    INTEGER PRIMARY KEY,
  at           INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_pending_chat_seq ON pending_pages (chat_id, seq);
