-- =====================================================================
-- Database schema (Person 4)
-- Five tables: users, sessions, groups, group_members, messages.
-- "IF NOT EXISTS" means running this on every server start is safe:
-- existing tables (and their data) are left alone.
-- =====================================================================

-- One row per registered user. We NEVER store the plain password,
-- only a salted scrypt hash of it (see server/auth/auth.js).
CREATE TABLE IF NOT EXISTS users (
  username      TEXT PRIMARY KEY,
  password_hash TEXT    NOT NULL,   -- hex string of scrypt(password, salt)
  salt          TEXT    NOT NULL,   -- random 16 bytes (hex), unique per user
  created_at    INTEGER NOT NULL    -- unix time in ms
);

-- A login token lets a phone log back in automatically after it
-- reconnects (airplane mode, server restart) without retyping the password.
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  username   TEXT    NOT NULL REFERENCES users(username),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS groups (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  created_by TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id INTEGER NOT NULL REFERENCES groups(id),
  username TEXT    NOT NULL REFERENCES users(username),
  PRIMARY KEY (group_id, username)
);

-- Every chat message, one-to-one AND group.
--   seq    : server-assigned, always increasing. Used for offline sync
--            ("give me everything with seq > my last seq").
--   msg_id : client-generated unique id (UUID). UNIQUE stops duplicates:
--            if the client retries the same message, the 2nd insert is ignored.
--   Exactly one of to_user / group_id is set.
--   A group message is stored ONCE (not one copy per member);
--   members find it through group_members.
CREATE TABLE IF NOT EXISTS messages (
  seq       INTEGER PRIMARY KEY AUTOINCREMENT,
  msg_id    TEXT    NOT NULL UNIQUE,
  from_user TEXT    NOT NULL,
  to_user   TEXT,
  group_id  INTEGER,
  text      TEXT    NOT NULL,
  sent_at   INTEGER NOT NULL,   -- when the sender pressed send (client clock)
  stored_at INTEGER NOT NULL    -- when the server saved it (server clock)
);

CREATE INDEX IF NOT EXISTS idx_messages_to    ON messages(to_user);
CREATE INDEX IF NOT EXISTS idx_messages_from  ON messages(from_user);
CREATE INDEX IF NOT EXISTS idx_messages_group ON messages(group_id);
