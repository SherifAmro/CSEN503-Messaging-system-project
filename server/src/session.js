/**
 * Login, logout and "who is online" (presence).
 *
 * A socket is anonymous until the client sends `login` (or `register`).
 * After that, socket.username says who owns it, and the router trusts
 * that value instead of anything the client writes in a message.
 */

const clients = require("./clients");
const groups = require("./groups");
const { safeSend } = require("./send");
const hooks = require("./hooks");

function handleLogin(socket, msg) {
  const username = typeof msg.username === "string" ? msg.username.trim() : "";
  if (!username) {
    safeSend(socket, { type: "auth_error", reason: "bad_username" });
    return;
  }
  if (socket.username) {
    safeSend(socket, { type: "auth_error", reason: "already_logged_in" });
    return;
  }

  // TODO (Person 4): for "register", create the account; for "login",
  // check the password or token. Reply auth_error and return on failure.
  // Until then, any username is accepted so the demo and tests work.

  const wasOnline = clients.isOnline(username); // already on another device?
  socket.username = username;
  clients.add(username, socket);
  console.log(`[login] ${username} via ${socket.protocolName} (${clients.count()} online)`);

  safeSend(socket, {
    type: "auth_ok",
    username,
    token: null, // TODO (Person 4): real session token
    groups: groups.groupsOf(username).map((g) => ({ id: g.id, name: g.name })),
  });

  // Person 3: also send each group's members (auth_ok only has names).
  // Groups go first, so the client knows them before any missed group_msg.
  groups.sendGroupsOnLogin(username, socket);
  // Catch up on anything missed while offline (Person 4 plugs in via hooks.js).
  hooks.pushMissedMessages(socket, msg.lastSeq);

  // The new user gets the full list of who is online...
  safeSend(socket, { type: "presence", users: onlineList() });
  // ...and everyone else hears that this user came online (first device only).
  if (!wasOnline) broadcastPresence(username, true);
}

// Called when a socket closes or errors. Only this socket is affected.
function handleLogout(socket, reason) {
  if (!socket.username) return; // never logged in, nothing to clean up
  clients.remove(socket.username, socket);
  console.log(`[${reason}] ${socket.username} left (${clients.count()} online)`);
  // Only "offline" once their LAST device is gone.
  if (!clients.isOnline(socket.username)) broadcastPresence(socket.username, false);
}

function onlineList() {
  return clients.onlineUsers().map((username) => ({ username, online: true }));
}

function broadcastPresence(username, online) {
  const update = { type: "presence", users: [{ username, online }] };
  for (const other of clients.onlineUsers()) {
    if (other === username) continue;
    for (const s of clients.socketsOf(other)) safeSend(s, update);
  }
}

module.exports = { handleLogin, handleLogout };
