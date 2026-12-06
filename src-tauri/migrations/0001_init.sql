-- Pre-release: this migration is edited in place. After changing it, delete reader.db in the
-- app data folder (%APPDATA%\com.reader.app). Once a copy holds a library worth keeping,
-- stop editing this file and add 0002_*.sql instead (and register it in lib.rs).

CREATE TABLE books (
    id INTEGER PRIMARY KEY,
    hash TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    file_path TEXT NOT NULL,
    added_at INTEGER NOT NULL
);

CREATE TABLE positions (
    book_id INTEGER PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
