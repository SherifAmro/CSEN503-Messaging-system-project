/**
 * Keeps track of chat groups and who is in each one.
 *
 * The router asks this module two questions:
 *   - "Is this `to` a group?"            -> isGroup(groupId)
 *   - "Who should receive the message?"  -> membersOf(groupId)
 *
 * Groups live in memory for now, so they disappear when the server restarts.
 * TODO (Person 4): load and save groups in the database so they persist.
 */

const groups = new Map(); // groupId -> Set<userId>

// Returns an error reason string, or null on success.
function create(groupId, creator, members) {
  if (groups.has(groupId)) return "group_exists";
  // The creator is always a member, even if they didn't list themselves.
  // A Set also removes any name listed twice.
  groups.set(groupId, new Set([creator, ...members]));
  return null;
}

function isGroup(groupId) {
  return groups.has(groupId);
}

function membersOf(groupId) {
  return groups.get(groupId) || new Set();
}

function isMember(groupId, userId) {
  return membersOf(groupId).has(userId);
}

module.exports = { create, isGroup, membersOf, isMember };
