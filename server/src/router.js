/**
 * Decides where each incoming message goes.
 *
 * Message shapes (draft, final version agreed with Person 2):
 *   { type: "chat", msgId, from, to, timestamp, body }   to = user or group
 *   { type: "group_create", groupId, members: [userId, ...] }
 */

const WebSocket = require("ws");
const clients = require("./clients");
const groups = require("./groups");

function routeMessage(senderSocket, msg) {
  if (msg.type === "chat") return routeChat(senderSocket, msg);
  if (msg.type === "group_create") return createGroup(senderSocket, msg);
  safeSend(senderSocket, { type: "error", reason: "unknown_type" });
}

function routeChat(senderSocket, msg) {
  // Who sent it comes from the socket (set at "hello"), not from msg.from,
  // so a client can't pretend to be someone else.
  const sender = senderSocket.userId;
  msg.from = sender;
  const isGroup = groups.isGroup(msg.to);

  // Only members may post in a group. Check BEFORE the ack, so the sender
  // never thinks a rejected message was delivered.
  if (isGroup && !groups.isMember(msg.to, sender)) {
    safeSend(senderSocket, { type: "error", reason: "not_in_group", msgId: msg.msgId });
    return;
  }

  // Stamp server receive time (used later for latency metrics).
  msg.serverTs = Date.now();

  // TODO (Person 4): save msg to the database BEFORE acknowledging,
  // and skip it if msgId was already stored (no duplicates).

  // Acknowledge to the sender so it knows not to retry (no loss).
  safeSend(senderSocket, { type: "ack", msgId: msg.msgId });

  if (isGroup) {
    // One copy to every member except the sender (they already have it).
    // The message keeps to = groupId, so each phone shows it in the
    // group's chat log, not in a one-to-one chat with the sender.
    for (const member of groups.membersOf(msg.to)) {
      if (member !== sender) deliverTo(member, msg);
    }
  } else {
    deliverTo(msg.to, msg);
  }
}

function createGroup(senderSocket, msg) {
  // Keep only real names; ignore junk like "" or numbers from a bad client.
  const members = Array.isArray(msg.members)
    ? msg.members.filter((m) => typeof m === "string" && m !== "")
    : [];
  if (!msg.groupId || clients.isOnline(msg.groupId)) {
    // A group can't share a name with a user, or "to" would be ambiguous.
    safeSend(senderSocket, { type: "error", reason: "bad_group_id" });
    return;
  }

  const error = groups.create(msg.groupId, senderSocket.userId, members);
  if (error) {
    safeSend(senderSocket, { type: "error", reason: error });
    return;
  }

  const memberList = [...groups.membersOf(msg.groupId)];
  console.log(`[group] ${msg.groupId} created by ${senderSocket.userId}: ${memberList.join(", ")}`);

  // Tell every online member (creator included) so the group appears
  // in their chat list right away.
  const notice = { type: "group_created", groupId: msg.groupId, members: memberList };
  for (const member of memberList) deliverTo(member, notice);
}

function deliverTo(userId, msg) {
  for (const socket of clients.socketsOf(userId)) {
    safeSend(socket, msg);
  }
  // If the recipient is offline, nothing is sent now;
  // the stored message is delivered when they reconnect (Person 4).
}

// Send only to open sockets, and never let one bad socket throw.
function safeSend(socket, obj) {
  if (socket.readyState !== WebSocket.OPEN) return;
  try {
    // TODO (Person 2): replace with protocol.encode(obj, socket.protocolType)
    socket.send(JSON.stringify(obj));
  } catch (err) {
    console.log(`[send-failed] ${socket.userId}: ${err.message}`);
  }
}

module.exports = { routeMessage, safeSend };
