// =====================================================================
// mock-server.js (Person 3): a stand-in server for building the client
// before the real one speaks protocol/spec.js. DEVELOPMENT ONLY. The real
// server is /server (Person 1); this file is not part of the final app.
//
// It follows the spec closely enough to test the whole UI: login,
// presence, one-to-one chat, groups (using the REAL server/src/groups.js),
// acks, delivered receipts, duplicate msgIds and offline sync. Both
// protocols work: text frames = A (JSON), binary frames = B.
//
// Run:  npm run mock      (port 3000, like the real server)
//       npm run dev       (in another terminal, then open localhost:5173)
// Any username/password is accepted.
// =====================================================================

import http from 'node:http';
import { createRequire } from 'node:module';
import { WebSocketServer } from 'ws';
import { getCodec, detectProtocol } from '../../protocol/index.js';

const require = createRequire(import.meta.url);
const groups = require('../../server/src/groups.js'); // CommonJS, like the server

const PORT = Number(process.env.PORT) || 3000;

const sockets = new Map(); // username -> Set<socket>
const knownUsers = new Set(); // everyone who has ever logged in
const stored = []; // every chat / group_msg, in seq order
const seqByMsgId = new Map(); // msgId -> seq (duplicate check)
let lastSeq = 0;

// ---------------- sending ----------------

function send(socket, msg) {
  if (socket.readyState !== socket.OPEN) return;
  socket.send(socket.codec.encode(msg)); // each socket answers in its own protocol
}

function sendToUser(username, msg) {
  for (const socket of sockets.get(username) || []) send(socket, msg);
}

function broadcastPresence() {
  const users = [...knownUsers].sort().map((u) => ({ username: u, online: sockets.has(u) }));
  for (const set of sockets.values()) for (const socket of set) send(socket, { type: 'presence', users });
}

// ---------------- storing chat messages ----------------

/** Save a chat/group_msg once (by msgId), ack the sender, return it (or null if duplicate). */
function storeAndAck(socket, msg) {
  if (seqByMsgId.has(msg.msgId)) {
    send(socket, { type: 'ack', msgId: msg.msgId, seq: seqByMsgId.get(msg.msgId) });
    return null; // duplicate: already delivered once
  }
  const saved = { ...msg, seq: ++lastSeq, from: socket.user, synced: false };
  stored.push(saved);
  seqByMsgId.set(saved.msgId, saved.seq);
  send(socket, { type: 'ack', msgId: saved.msgId, seq: saved.seq });
  return saved;
}

function involves(msg, username) {
  if (msg.type === 'group_msg') return groups.isMember(msg.groupId, username);
  return msg.from === username || msg.to === username;
}

// ---------------- handling one message ----------------

function handle(socket, msg) {
  if (msg.type === 'login' || msg.type === 'register') {
    const username = String(msg.username || '').trim();
    if (!username) return send(socket, { type: 'auth_error', reason: 'Username is required' });

    socket.user = username;
    knownUsers.add(username);
    if (!sockets.has(username)) sockets.set(username, new Set());
    sockets.get(username).add(socket);

    const myGroups = groups.groupsOf(username).map((g) => ({ id: g.groupId, name: g.name }));
    send(socket, { type: 'auth_ok', username, token: null, groups: myGroups });
    groups.sendGroupsOnLogin(username, socket, send);

    // Offline sync: everything newer than what the client already has.
    const missed = stored.filter((m) => m.seq > (msg.lastSeq || 0) && involves(m, username));
    for (const m of missed) send(socket, { ...m, synced: true });
    send(socket, { type: 'sync_done', count: missed.length });

    broadcastPresence();
    console.log(`[login] ${username} (${msg.type}, sent ${missed.length} missed)`);
    return;
  }

  if (!socket.user) return send(socket, { type: 'error', reason: 'log in first' });

  switch (msg.type) {
    case 'chat': {
      if (!msg.to) return send(socket, { type: 'error', reason: 'chat needs "to"' });
      const saved = storeAndAck(socket, msg);
      if (saved) sendToUser(saved.to, saved);
      return;
    }
    case 'group_msg': {
      if (!groups.isMember(msg.groupId, socket.user)) {
        return send(socket, { type: 'error', reason: 'not a member of that group' });
      }
      const saved = storeAndAck(socket, msg);
      if (saved) groups.routeGroupMessage(saved, sendToUser);
      return;
    }
    case 'group_create':
      try {
        groups.handleGroupCreate(socket.user, msg, sendToUser);
      } catch (err) {
        send(socket, { type: 'error', reason: err.message });
      }
      return;
    case 'receipt':
      // "I got msgId from <from>" -> tell <from> it was delivered.
      sendToUser(msg.from, { type: 'delivered', msgId: msg.msgId, by: socket.user });
      return;
    case 'ping':
      return send(socket, { type: 'pong', t: msg.t });
    default:
      return send(socket, { type: 'error', reason: `unhandled type ${msg.type}` });
  }
}

// ---------------- server ----------------

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Mock chat server. Open the Vite dev server (port 5173) instead.\n');
});

const wss = new WebSocketServer({ server });

wss.on('connection', (socket) => {
  socket.codec = getCodec('json');
  socket.user = null;

  socket.on('message', (data, isBinary) => {
    socket.codec = getCodec(detectProtocol(isBinary));
    let msg;
    try {
      msg = socket.codec.decode(data);
    } catch (err) {
      send(socket, { type: 'error', reason: `bad message: ${err.message}` });
      return;
    }
    handle(socket, msg);
  });

  socket.on('close', () => {
    if (!socket.user) return;
    const set = sockets.get(socket.user);
    set.delete(socket);
    if (set.size === 0) sockets.delete(socket.user);
    broadcastPresence();
    console.log(`[close] ${socket.user}`);
  });
});

server.listen(PORT, () => console.log(`Mock chat server on ws://localhost:${PORT}`));
