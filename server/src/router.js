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
const hooks = require("./hooks");

function routeMessage(socket, msg) {
  switch (msg.type) {
    case "chat":         return routeChat(socket, msg);
    case "group_msg":    return routeGroupMsg(socket, msg);
    case "group_create": return createGroup(socket, msg);
    case "receipt":      return routeReceipt(socket, msg);
    case "ping":         return safeSend(socket, { type: "pong", t: msg.t });
    case "sync":         return hooks.pushMissedMessages(socket, msg.lastSeq);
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

  const saved = saveOnce(socket, { to: msg.to, groupId: null, ...pick(msg) });
  if (!saved) return; // a retry we already delivered, or saving failed

  deliverTo(saved.to, hooks.toWireMessage(saved, false));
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

  const saved = saveOnce(socket, { to: null, groupId: msg.groupId, ...pick(msg) });
  if (!saved) return;

  const out = hooks.toWireMessage(saved, false);
  for (const member of groups.membersOf(saved.groupId)) {
    if (member !== socket.username) deliverTo(member, out);
  }
}

// The fields every chat and group message shares. `from` comes from the
// login, never from the client.
function pick(msg) {
  return { msgId: msg.msgId, text: msg.text, sentAt: msg.sentAt };
}

/**
 * Save the message (once per msgId), then ack it.
 * Returns the saved message (with its server seq) if it should be delivered,
 * or null if it must not be delivered.
 *
 *  - New message      -> ack, return it: deliver.
 *  - Same msgId again -> the client retried because our ack got lost.
 *                        Ack again with the ORIGINAL seq, return null:
 *                        it was already delivered once (no duplicates).
 *  - Save failed      -> no ack, so the client retries later (no loss).
 */
function saveOnce(socket, fields) {
  let result;
  try {
    result = hooks.saveMessage({ ...fields, from: socket.username });
  } catch (err) {
    console.log(`[save-failed] ${socket.username}: ${err.message}`);
    return null;
  }

  const { message, duplicate } = result;
  safeSend(socket, { type: "ack", msgId: message.msgId, seq: message.seq });
  if (duplicate) {
    console.log(`[duplicate] ${socket.username} resent ${message.msgId}, acked again`);
    return null;
  }
  return message;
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
