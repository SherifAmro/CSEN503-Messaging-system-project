/**
 * Keeps track of chat groups and who is in each one.
 *
 * Following Person 2's spec, the SERVER picks each group's id (a number),
 * and the client only chooses the display name. Two groups may share a
 * name ("Study group") without clashing, because their ids differ.
 *
 * Groups are saved in SQLite (Person 4), in the `groups` and
 * `group_members` tables, so they survive a server restart. The members
 * table is also what offline sync uses to find a user's group messages.
 */

const { safeSend } = require("./send");
const store = require("./database");

function create(name, creator, members) {
  // The creator is always a member, even if they didn't list themselves.
  // Only registered users can be members: a name with no account is skipped.
  // (store.createGroup also removes any name listed twice.)
  const real = members.filter((u) => u !== creator && store.getUser(u));
  return get(store.createGroup(name, creator, real));
}

// { id, name, members: Set<username> }, or null if there is no such group.
function get(groupId) {
  const id = Number(groupId);
  if (!Number.isInteger(id)) return null;
  const row = store.getGroup(id);
  if (!row) return null;
  return { id: row.id, name: row.name, members: new Set(store.getGroupMembers(id)) };
}

function membersOf(groupId) {
  const group = get(groupId);
  return group ? group.members : new Set();
}

function isMember(groupId, username) {
  return membersOf(groupId).has(username);
}

// Every group this user belongs to (sent in auth_ok after login).
function groupsOf(username) {
  return store.getGroupsOfUser(username).map((row) => get(row.id));
}

/**
 * (Person 3) Called by session.js right after auth_ok.
 *
 * auth_ok only lists each group's id and name, but the client also needs
 * the members (to show "delivered to all" as ✓✓, and the member list).
 * So send one group_created per group, the same message a client gets when
 * a group is first made, and the client handles both the same way.
 */
function sendGroupsOnLogin(username, socket) {
  for (const group of groupsOf(username)) {
    safeSend(socket, {
      type: "group_created",
      groupId: group.id,
      name: group.name,
      members: [...group.members],
    });
  }
}

module.exports = { create, get, membersOf, isMember, groupsOf, sendGroupsOnLogin };
