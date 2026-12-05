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

// TODO (Person 3): add sendGroupsOnLogin(username, socket) here.
// session.js will call it right after sending auth_ok.

module.exports = { create, get, membersOf, isMember, groupsOf };
