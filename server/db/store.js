// =====================================================================
// store.js  (Person 4) — everything that touches the database lives here.
//
// We use SQLite through Node's BUILT-IN module "node:sqlite" (Node >= 22.13),
// so there is nothing to compile or install.
//
// PERSISTENCE SWITCH (used for our "persistence on vs off" metric):
//   PERSIST=on  (default) -> data is written to server/data/chat.db on disk
//   PERSIST=off           -> SQLite runs in RAM (":memory:"), lost on restart
// The SQL and code are identical in both modes, so the only difference we
// measure is the cost of writing to disk.
// =====================================================================

const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
const DEFAULT_FILE = path.join(__dirname, '..', 'data', 'chat.db');

/**
 * Open the database and return an object with one function per operation.
 * options.persist : true = disk file, false = in-memory only
 * options.file    : path of the .db file (only used when persist = true)
 */
function createStore(options = {}) {
  const persist = options.persist ?? process.env.PERSIST !== 'off';
  const file = options.file || process.env.DB_FILE || DEFAULT_FILE;

  let db;
  if (persist) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    db = new DatabaseSync(file);
    // WAL = write-ahead log: faster writes, readers don't block writers.
    // synchronous = FULL: every commit is flushed to disk before we
    // continue, so an ACKed message survives a crash.
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = FULL;');
  } else {
    db = new DatabaseSync(':memory:');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA); // create tables if they don't exist yet

  // Prepared statements: SQL is parsed once, then reused (faster + safe
  // from SQL injection because values are passed separately with "?").
  const q = {
    insertUser: db.prepare(
      'INSERT INTO users (username, password_hash, salt, created_at) VALUES (?, ?, ?, ?)'),
    getUser: db.prepare('SELECT * FROM users WHERE username = ?'),

    insertSession: db.prepare(
      'INSERT INTO sessions (token, username, created_at) VALUES (?, ?, ?)'),
    getSession: db.prepare('SELECT username FROM sessions WHERE token = ?'),

    insertGroup: db.prepare(
      'INSERT INTO groups (name, created_by, created_at) VALUES (?, ?, ?)'),
    addMember: db.prepare(
      'INSERT OR IGNORE INTO group_members (group_id, username) VALUES (?, ?)'),
    getMembers: db.prepare('SELECT username FROM group_members WHERE group_id = ?'),
    getGroup: db.prepare('SELECT * FROM groups WHERE id = ?'),
    groupsOfUser: db.prepare(
      `SELECT g.* FROM groups g JOIN group_members m ON m.group_id = g.id
       WHERE m.username = ? ORDER BY g.id`),

    // INSERT OR IGNORE: if msg_id already exists, nothing happens (changes = 0).
    // This is the server-side duplicate filter.
    insertMessage: db.prepare(
      `INSERT OR IGNORE INTO messages
         (msg_id, from_user, to_user, group_id, text, sent_at, stored_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`),
    getByMsgId: db.prepare('SELECT * FROM messages WHERE msg_id = ?'),

    // The heart of offline sync: every message this user should see
    // (sent by them, sent to them, or sent to one of their groups)
    // that is newer than the last one they have.
    since: db.prepare(
      `SELECT * FROM messages
       WHERE seq > ?
         AND (to_user = ? OR from_user = ?
              OR group_id IN (SELECT group_id FROM group_members WHERE username = ?))
       ORDER BY seq
       LIMIT ?`),
  };

  return {
    persist,

    // ---------- users ----------
    createUser(username, passwordHash, salt) {
      q.insertUser.run(username, passwordHash, salt, Date.now());
    },
    getUser(username) {
      return q.getUser.get(username) || null;
    },

    // ---------- sessions (auto re-login tokens) ----------
    createSession(token, username) {
      q.insertSession.run(token, username, Date.now());
    },
    usernameForToken(token) {
      const row = q.getSession.get(token);
      return row ? row.username : null;
    },

    // ---------- groups (tables owned by Person 4, used by Person 3) ----------
    // One transaction: the group and ALL its members are saved, or nothing is.
    createGroup(name, createdBy, members) {
      db.exec('BEGIN');
      try {
        const { lastInsertRowid } = q.insertGroup.run(name, createdBy, Date.now());
        const groupId = Number(lastInsertRowid);
        for (const u of new Set([createdBy, ...members])) q.addMember.run(groupId, u);
        db.exec('COMMIT');
        return groupId;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    addGroupMember(groupId, username) {
      q.addMember.run(groupId, username);
    },
    getGroupMembers(groupId) {
      return q.getMembers.all(groupId).map((r) => r.username);
    },
    getGroup(groupId) {
      return q.getGroup.get(groupId) || null;
    },
    getGroupsOfUser(username) {
      return q.groupsOfUser.all(username);
    },

    // ---------- messages ----------
    /**
     * Save a message. Returns { message, duplicate }.
     * duplicate = true means we already had this msg_id (a client retry):
     * the caller should ACK it again but must NOT deliver it a second time.
     */
    saveMessage({ msgId, from, to = null, groupId = null, text, sentAt }) {
      const result = q.insertMessage.run(
        msgId, from, to, groupId, text, sentAt ?? Date.now(), Date.now());
      const duplicate = result.changes === 0;
      return { message: rowToMessage(q.getByMsgId.get(msgId)), duplicate };
    },

    /**
     * All messages for `username` with seq > lastSeq, oldest first.
     * Person 1's hooks.js calls this after login and on `sync`, without a
     * limit, so by default it returns EVERYTHING (-1 = no limit in SQLite).
     */
    getMessagesSince(username, lastSeq = 0, limit = -1) {
      return q.since.all(Number(lastSeq) || 0, username, username, username, limit).map(rowToMessage);
    },

    close() {
      db.close();
    },
  };
}

// Database rows use snake_case; the rest of the app uses camelCase.
function rowToMessage(row) {
  return {
    seq: row.seq,
    msgId: row.msg_id,
    from: row.from_user,
    to: row.to_user,
    groupId: row.group_id,
    text: row.text,
    sentAt: row.sent_at,
    storedAt: row.stored_at,
  };
}

module.exports = { createStore };
