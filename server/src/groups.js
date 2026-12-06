/**
 * Keeps track of chat groups and who is in each one.
 *
 * Following Person 2's spec, the SERVER picks each group's id (a number),
 * and the client only chooses the display name. Two groups may share a
 * name ("Study group") without clashing, because their ids differ.
 *
 * Groups live in memory for now, so they disappear when the server restarts.
 * TODO (Person 4): load and save groups in the database so they persist.
 */

const { safeSend } = require("./send");

const groups = new Map(); // groupId (number) -> { id, name, members: Set<username> }
let nextId = 1;

function create(name, creator, members) {
  // The creator is always a member, even if they didn't list themselves.
  // A Set also removes any name listed twice.
  const group = { id: nextId++, name, members: new Set([creator, ...members]) };
  groups.set(group.id, group);
  return group;
}

function get(groupId) {
  return groups.get(groupId) || null;
}

function membersOf(groupId) {
  const group = groups.get(groupId);
  return group ? group.members : new Set();
}

function isMember(groupId, username) {
  return membersOf(groupId).has(username);
}

// Every group this user belongs to (sent in auth_ok after login).
function groupsOf(username) {
  return [...groups.values()].filter((g) => g.members.has(username));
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
