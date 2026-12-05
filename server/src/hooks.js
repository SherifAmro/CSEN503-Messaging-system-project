/**
 * Plug-in point for Person 4 (database): sending missed messages.
 *
 * When a client logs in, or later sends `sync`, it tells us `lastSeq`:
 * the seq of the newest message it already has. Everything newer was
 * missed while it was offline, and must be pushed to it right away.
 *
 * Split of work:
 *   - Person 4 only FINDS the messages (a database query).
 *   - This file SENDS them, using the client's protocol, then `sync_done`.
 * So Person 4 never has to touch sockets or encoding.
 *
 * How Person 4 plugs in (once, e.g. in db.js):
 *
 *   const hooks = require("./hooks");
 *   hooks.setMissedMessagesSource((username, lastSeq) => {
 *     // return stored chat / group_msg objects for this user with
 *     // seq > lastSeq, oldest first (lastSeq null = new device: all history)
 *   });
 */

const { safeSend } = require("./send");

// Until Person 4 plugs in, there is no stored history, so nothing is missed.
let missedMessagesSource = () => [];

function setMissedMessagesSource(fn) {
  missedMessagesSource = fn;
}

function pushMissedMessages(socket, lastSeq) {
  let missed = [];
  try {
    missed = missedMessagesSource(socket.username, lastSeq) || [];
  } catch (err) {
    // A database error must not crash the server or block the login.
    console.log(`[sync-failed] ${socket.username}: ${err.message}`);
  }

  for (const msg of missed) {
    // synced: true tells the client "this is an old message, resent".
    safeSend(socket, { ...msg, synced: true });
  }
  // Lets the client know the catch-up is finished (e.g. hide a spinner).
  safeSend(socket, { type: "sync_done", count: missed.length });

  if (missed.length > 0) {
    console.log(`[sync] ${socket.username}: sent ${missed.length} missed message(s)`);
  }
}

module.exports = { setMissedMessagesSource, pushMissedMessages };
