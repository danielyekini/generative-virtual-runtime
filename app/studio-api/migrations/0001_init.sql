CREATE TABLE IF NOT EXISTS library_entries (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('program', 'transcript')),
  collection TEXT NOT NULL,
  format TEXT NOT NULL,
  title TEXT NOT NULL,
  original_name TEXT,
  object_key TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  bank_run_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS library_entries_kind_owner ON library_entries (kind, owner);
CREATE INDEX IF NOT EXISTS library_entries_collection ON library_entries (collection);
CREATE INDEX IF NOT EXISTS library_entries_sha256 ON library_entries (sha256);
