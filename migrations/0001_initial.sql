-- Initial Quartermaster schema. SQLx tracks completed migrations and checksums.
CREATE TABLE users (
 id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL CHECK(password_hash GLOB '$argon2id$*'),
 role TEXT NOT NULL CHECK(role IN ('admin','member')),
 disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1)),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE sessions (
 id_hash TEXT PRIMARY KEY CHECK(length(id_hash)=64),
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX sessions_owner ON sessions(user_id);
CREATE TABLE account_data_state (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision BETWEEN 0 AND 9007199254740991),
 initialized INTEGER NOT NULL DEFAULT 0 CHECK(initialized IN (0,1)),
 generation TEXT NOT NULL DEFAULT (lower(hex(randomblob(16)))) CHECK(length(generation)=32),
 sync_floor INTEGER NOT NULL DEFAULT 0 CHECK(sync_floor BETWEEN 0 AND revision)
) STRICT;

CREATE TABLE records (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('entries','customCatalog','paintCompanies','paints','paintRecipes','paintingSessions')),
 id TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND json_extract(payload,'$.id') IS id),
 updated_at TEXT NOT NULL, PRIMARY KEY(user_id,kind,id)
) STRICT, WITHOUT ROWID;

CREATE TABLE record_links (
 user_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
 target_kind TEXT NOT NULL, target_id TEXT NOT NULL,
 PRIMARY KEY(user_id,kind,id,target_kind,target_id),
 FOREIGN KEY(user_id,kind,id) REFERENCES records ON DELETE CASCADE,
 FOREIGN KEY(user_id,target_kind,target_id) REFERENCES records DEFERRABLE INITIALLY DEFERRED
) STRICT, WITHOUT ROWID;
CREATE INDEX inbound ON record_links(user_id,target_kind,target_id);

CREATE TABLE record_counts (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, total INTEGER NOT NULL CHECK(total BETWEEN 0 AND 50000),
 PRIMARY KEY(user_id,kind)
) STRICT, WITHOUT ROWID;
CREATE TRIGGER added AFTER INSERT ON records BEGIN
 INSERT INTO record_counts VALUES(NEW.user_id,NEW.kind,1)
 ON CONFLICT(user_id,kind) DO UPDATE SET total=total+1;
END;
CREATE TRIGGER removed AFTER DELETE ON records BEGIN
 UPDATE record_counts SET total=total-1 WHERE user_id=OLD.user_id AND kind=OLD.kind;
END;

-- Keep just the last changed revision per key, including tombstones.
CREATE TABLE changes (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
 PRIMARY KEY(user_id,kind,id)
) STRICT, WITHOUT ROWID;
CREATE INDEX changed_since ON changes(user_id,revision);
