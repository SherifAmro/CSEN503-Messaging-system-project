/**
 * Decides where each message from a logged-in client goes.
 * Message types and fields follow Person 2's spec (protocol/spec.js).
 *
 * Rule: the sender is ALWAYS socket.username (set at login), never a
 * "from" field written by the client, so nobody can pretend to be someone else.
 */

const clients = require("./clients");
const groups = require("./groups");
const { safeSend, sendError } = require("./send");

// Every chat/group message gets a server sequence number, so clients can
// say "send me everything after seq N" when they reconnect.
// TODO (Person 4): use the database row id instead, so seq survives restarts.
let nextSeq = 1;

function routeMessage(socket, msg) {
  switch (msg.type) {
    case "chat":         return routeChat(socket, msg);
    case "group_msg":    return routeGroupMsg(socket, msg);
    case "group_create": return createGroup(socket, msg);
    case "receipt":      return routeReceipt(socket, msg);
    case "ping":         return safeSend(socket, { type: "pong", t: msg.t });
    case "sync":
      // TODO (Person 4): send every stored message with seq > msg.lastSeq.
      return safeSend(socket, { type: "sync_done", count: 0 });
    default:
      // e.g. a client sending a server-only type like "auth_ok".
      return sendError(socket, "unexpected_type");
  }
}

// One-to-one message.
function routeChat(socket, msg) {
  if (!isText(msg.msgId) || !isText(msg.to) || typeof msg.text !== "string") {
    return sendError(socket, "bad_message");
  }

  // Build a fresh object with exactly the spec's fields, filled in by the server.
  const out = {
    type: "chat",
    seq: nextSeq++,
    msgId: msg.msgId,      // made by the client; never changed (no duplicates/loss)
    from: socket.username,
    to: msg.to,
    text: msg.text,
    sentAt: msg.sentAt,    // client's send time, used for latency metrics
    synced: false,         // true only when Person 4 resends it after a reconnect
  };

  // TODO (Person 4): save `out` to the database BEFORE acknowledging,
  // and skip it if msgId was already stored (no duplicates).

  // Ack tells the sender "saved", so it stops retrying (no loss).
  safeSend(socket, { type: "ack", msgId: out.msgId, seq: out.seq });
  deliverTo(out.to, out);
}

// Message to a group: one copy to every member except the sender.
function routeGroupMsg(socket, msg) {
  if (!isText(msg.msgId) || typeof msg.text !== "string") {
    return sendError(socket, "bad_message");
  }
  // Only members may post. Checked BEFORE the ack, so the sender never
  // thinks a rejected message was delivered.
  if (!groups.isMember(msg.groupId, socket.username)) {
    return sendError(socket, "not_in_group");
  }

  const out = {
    type: "group_msg",
    seq: nextSeq++,
    msgId: msg.msgId,
    from: socket.username,
    groupId: msg.groupId,
    text: msg.text,
    sentAt: msg.sentAt,
    synced: false,
  };

  // TODO (Person 4): save `out` before acknowledging (same as routeChat).
  safeSend(socket, { type: "ack", msgId: out.msgId, seq: out.seq });

  for (const member of groups.membersOf(out.groupId)) {
    if (member !== socket.username) deliverTo(member, out);
  }
}

function createGroup(socket, msg) {
  if (!isText(msg.name)) return sendError(socket, "bad_group_name");
  // Keep only real names; ignore junk like "" or numbers from a bad client.
  const members = Array.isArray(msg.members) ? msg.members.filter(isText) : [];

  const group = groups.create(msg.name, socket.username, members);
  const memberList = [...group.members];
  console.log(`[group] #${group.id} "${group.name}" by ${socket.username}: ${memberList.join(", ")}`);

  // Tell every online member (creator included) so the group shows up
  // in their chat list right away. Offline members get it at login (auth_ok).
  const notice = { type: "group_created", groupId: group.id, name: group.name, members: memberList };
  for (const member of memberList) deliverTo(member, notice);
}

// "I received msgId from <from>" -> tell <from> it was delivered (the second tick).
function routeReceipt(socket, msg) {
  if (!isText(msg.msgId) || !isText(msg.from)) return sendError(socket, "bad_message");
  deliverTo(msg.from, { type: "delivered", msgId: msg.msgId, by: socket.username });
}

function deliverTo(username, msg) {
  for (const socket of clients.socketsOf(username)) {
    safeSend(socket, msg);
  }
  // If the recipient is offline, nothing is sent now;
  // the stored message is delivered when they reconnect (Person 4).
}

function isText(value) {
  return typeof value === "string" && value !== "";
}

module.exports = { routeMessage };
