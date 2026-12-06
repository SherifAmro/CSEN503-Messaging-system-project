/**
 * Where the message store (Person 4's database) plugs into the server.
 *
 * The router and session code only call the functions below. They never
 * talk to the database directly, so swapping the store needs no other change.
 *
 *   saveMessage(...)        save once per msgId; tells us if it's a retry
 *   pushMissedMessages(...) catch a client up after login or `sync`
 *   toWireMessage(...)      stored message -> spec `chat` / `group_msg`
 *
 * How Person 4 plugs in (one line, once, e.g. at server start):
 *
 *   const { createStore } = require("../db/store");
 *   require("./hooks").useStore(createStore());
 *
 * Until then the server uses memory-store.js (same functions, kept in RAM).
 */

const { safeSend } = require("./send");

let store = require("./memory-store");

function useStore(newStore) {
  store = newStore;
}

// Returns { message, duplicate }. message.seq is the server's sequence number.
function saveMessage(fields) {
  return store.saveMessage(fields);
}

// Turn a stored message into exactly the fields of Person 2's spec.
// A stored message has either `to` (one-to-one) or `groupId` (group).
function toWireMessage(m, synced) {
  if (m.groupId !== null && m.groupId !== undefined) {
    return { type: "group_msg", seq: m.seq, msgId: m.msgId, from: m.from,
             groupId: m.groupId, text: m.text, sentAt: m.sentAt, synced };
  }
  return { type: "chat", seq: m.seq, msgId: m.msgId, from: m.from,
           to: m.to, text: m.text, sentAt: m.sentAt, synced };
}

/**
 * The client tells us lastSeq: the newest seq it already has (in `login`,
 * or in a later `sync`). Send everything newer, oldest first, marked
 * synced: true, then sync_done so the client knows the catch-up is over.
 * Direct messages AND messages of the user's groups are included.
 */
function pushMissedMessages(socket, lastSeq) {
  let missed = [];
  try {
    // null/undefined = new device: everything. (In SQL, "seq > NULL" would
    // match nothing, so it must become 0 here.)
    missed = store.getMessagesSince(socket.username, lastSeq || 0);
  } catch (err) {
    // A database error must not crash the server or block the login.
    console.log(`[sync-failed] ${socket.username}: ${err.message}`);
  }

  for (const m of missed) {
    safeSend(socket, toWireMessage(m, true));
  }
  safeSend(socket, { type: "sync_done", count: missed.length });

  if (missed.length > 0) {
    console.log(`[sync] ${socket.username}: sent ${missed.length} missed message(s)`);
  }
}

module.exports = { useStore, saveMessage, toWireMessage, pushMissedMessages };
