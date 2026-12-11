/**
 * database.js (Person 4) — the ONE SQLite store the whole server shares.
 *
 * Opened once, the first time any file requires it. Everything that needs
 * the database (hooks.js for messages, groups.js, session.js for accounts)
 * requires this file, so they all use the same connection.
 *
 *   PERSIST=on  (default) -> server/data/chat.db on disk, survives restarts
 *   PERSIST=off           -> in RAM only, lost on restart (for the metric)
 *   DB_FILE=<path>        -> use another .db file (the tests do this)
 */

const { createStore } = require("../db/store");

module.exports = createStore();
