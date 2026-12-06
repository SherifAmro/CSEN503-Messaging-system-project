/**
 * A tiny message store in RAM, used until Person 4's SQLite store is plugged in.
 *
 * It has the SAME two functions as Person 4's store (server/db/store.js),
 * so hooks.js can use either one without caring which:
 *   saveMessage({ msgId, from, to, groupId, text, sentAt }) -> { message, duplicate }
 *   getMessagesSince(username, lastSeq)                      -> [message, ...] oldest first
 *
 * Everything here is lost when the server restarts. That is the point of
 * Person 4's database; this file only keeps the server correct without it.
 */

const groups = require("./groups");

const messages = [];       // every saved message, in seq order
const byMsgId = new Map(); // msgId -> message, to spot client retries fast
let nextSeq = 1;

function saveMessage({ msgId, from, to = null, groupId = null, text, sentAt }) {
  // Same msgId again = the client retried. Return the ORIGINAL message
  // (same seq) and say it's a duplicate, so it is not delivered twice.
  if (byMsgId.has(msgId)) {
    return { message: byMsgId.get(msgId), duplicate: true };
  }
  const message = { seq: nextSeq++, msgId, from, to, groupId, text, sentAt: sentAt ?? Date.now() };
  messages.push(message);
  byMsgId.set(msgId, message);
  return { message, duplicate: false };
}

// Messages this user should see: sent by them, sent to them, or sent
// to one of their groups, newer than lastSeq.
function getMessagesSince(username, lastSeq) {
  return messages.filter(
    (m) =>
      m.seq > lastSeq &&
      (m.to === username ||
        m.from === username ||
        (m.groupId !== null && groups.isMember(m.groupId, username)))
  );
}

module.exports = { saveMessage, getMessagesSince };
