/**
 * Group chat (Person 3).
 *
 * Keeps the list of groups and their members, and decides who receives
 * each group message. It never touches sockets or the wire format itself:
 * the caller passes in the function that sends, so this file works the
 * same with Protocol A or B and is easy to test.
 *
 * Messages used (protocol/spec.js):
 *   client -> server  group_create { name, members }
 *   server -> client  group_created { groupId, name, members }
 *   both directions   group_msg { seq, msgId, from, groupId, text, sentAt, synced }
 *
 * How the server uses it:
 *   - "group_create" arrives  -> handleGroupCreate(username, msg, sendToUser)
 *   - "group_msg" arrives     -> check isMember(), save + ack it like a chat
 *                                message, then routeGroupMessage(saved, sendToUser)
 *   - right after auth_ok     -> sendGroupsOnLogin(username, socket, send)
 *
 * Storage: in memory for now. TODO (Person 4): keep the groups and
 * group_members tables in SQLite and load them here on startup.
 */

const groups = new Map(); // groupId -> { groupId, name, members: Set<username> }
let nextGroupId = 1;

/** Make a group. The creator is always a member. Throws on bad input. */
function createGroup(creator, name, members) {
  const cleanName = String(name || "").trim();
  if (!cleanName) throw new Error("group name is required");

  const memberSet = new Set(
    [creator, ...(members || [])].map((m) => String(m).trim()).filter(Boolean)
  );
  if (memberSet.size < 2) throw new Error("a group needs at least 2 members");

  const group = { groupId: nextGroupId++, name: cleanName, members: memberSet };
  groups.set(group.groupId, group);
  return group;
}

function isMember(groupId, username) {
  const group = groups.get(groupId);
  return Boolean(group && group.members.has(username));
}

/** All groups this user belongs to. */
function groupsOf(username) {
  return [...groups.values()].filter((g) => g.members.has(username));
}

/** Who should receive a group message: every member except the sender. */
function recipientsOf(groupId, sender) {
  const group = groups.get(groupId);
  if (!group) return [];
  return [...group.members].filter((m) => m !== sender);
}

/** The group_created message describing a group (Set -> array for the wire). */
function groupCreatedMessage(group) {
  return {
    type: "group_created",
    groupId: group.groupId,
    name: group.name,
    members: [...group.members],
  };
}

// ---------------- entry points for the server ----------------

/**
 * A client asked to create a group. Tell every member (creator included),
 * so it appears in everyone's chat list straight away.
 * @param sendToUser (username, msgObject) => void, sends to all that user's
 *                   open sockets, does nothing if they're offline
 * Throws if the request is invalid; the caller replies with an error.
 */
function handleGroupCreate(username, msg, sendToUser) {
  const group = createGroup(username, msg.name, msg.members);
  const announcement = groupCreatedMessage(group);
  for (const member of group.members) sendToUser(member, announcement);
  return group;
}

/**
 * Forward a group message that the server has already checked, saved
 * (with seq and from filled in) and acknowledged to the sender.
 * Online members get it now. Offline members get it from offline sync
 * when they reconnect, because it is saved with its groupId.
 */
function routeGroupMessage(msg, sendToUser) {
  for (const member of recipientsOf(msg.groupId, msg.from)) {
    sendToUser(member, msg);
  }
}

/**
 * auth_ok only lists group ids and names. Right after it, send one
 * group_created per group so the client also knows every group's members
 * (it needs them to show "delivered 2/3").
 * @param send (socket, msgObject) => void
 */
function sendGroupsOnLogin(username, socket, send) {
  for (const group of groupsOf(username)) {
    send(socket, groupCreatedMessage(group));
  }
}

module.exports = {
  createGroup,
  isMember,
  groupsOf,
  recipientsOf,
  handleGroupCreate,
  routeGroupMessage,
  sendGroupsOnLogin,
};
