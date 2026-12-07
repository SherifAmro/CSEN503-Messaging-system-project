// =====================================================================
// p2-test-server.js  (Person 2) — a SMALL server to run and demo the two
// protocols, ACKs and retries on their own. Everything is kept in memory.
// In the team's real server, Person 1 does the routing and Person 4's
// database replaces the in-memory arrays below. The protocol parts
// (wire.receive / wire.send and the ACK rules) stay exactly the same.
//
// Run:   cd server && npm install && node p2-test-server.js
//        (stop the real server first: both use port 3000, or set PORT=3001)
// Open:  http://localhost:3000            (protocol test page)
// Env:   PROTOCOL=auto|json|binary   which protocols to accept (default auto = both)
//        DROP_RATE=0.3               randomly "lose" 30% of incoming chat messages,
//                                    to show that ACK + retry still delivers everything
// =====================================================================

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');
const wire = require('./protocol/wire');

const PORT = Number(process.env.PORT) || 3000;
const DROP_RATE = Number(process.env.DROP_RATE) || 0;
const ROOT = path.join(__dirname, '..');

// ---------------- in-memory "database" (test only) ----------------
const users = new Map();     // username -> { password, token }   (test only: Person 4 hashes passwords)
const tokens = new Map();    // token -> username
const messages = [];         // stored messages, index = seq - 1
const seqByMsgId = new Map();// msgId -> seq   (duplicate filter)
const groups = new Map();    // groupId -> { name, members[] }
const online = new Map();    // username -> Set of sockets
let byteCount = { in: 0, out: 0 };

// ---------------- HTTP: test page + the shared protocol files ----------------
const STATIC = {
  '/': 'server/p2-test-page.html',
};
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/stats/json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ protocolMode: wire.MODE, bytesIn: byteCount.in, bytesOut: byteCount.out,
      connections: [...wss.clients].map((c) => ({ user: c.username, protocol: c.chatProtocol })) }));
  }
  // Serve the browser test page and the ES-module files it imports.
  let file = STATIC[url];
  if (!file && (url.startsWith('/protocol/') || url.startsWith('/client/src/net/')) && url.endsWith('.js')) file = url.slice(1);
  const full = file && path.normalize(path.join(ROOT, file));
  if (!full || !full.startsWith(ROOT) || !fs.existsSync(full)) return res.writeHead(404).end('not found');
  res.writeHead(200, { 'Content-Type': full.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' });
  fs.createReadStream(full).pipe(res);
});

// ---------------- WebSocket ----------------
const wss = new WebSocketServer({ server });

function send(ws, msg) { byteCount.out += wire.send(ws, msg); }
function sendToUser(username, msg, except) {
  for (const s of online.get(username) || []) if (s !== except) send(s, msg);
}
function broadcastPresence() {
  const list = [...users.keys()].map((u) => ({ username: u, online: online.has(u) }));
  for (const ws of wss.clients) if (ws.username) send(ws, { type: 'presence', users: list });
}

/** Messages this user should see with seq > lastSeq (Person 4 does this with SQL). */
function missedMessages(username, lastSeq) {
  return messages.slice(lastSeq || 0).filter((m) =>
    m.to === username || m.from === username ||
    (m.groupId && groups.get(m.groupId)?.members.includes(username)));
}

/** SAVE FIRST (dedupe by msgId), then the caller forwards and ACKs. */
function store(from, msg) {
  if (seqByMsgId.has(msg.msgId)) return { stored: messages[seqByMsgId.get(msg.msgId) - 1], duplicate: true };
  const stored = { type: msg.type, seq: messages.length + 1, msgId: msg.msgId, from,
    to: msg.type === 'chat' ? msg.to : undefined, groupId: msg.type === 'group_msg' ? msg.groupId : undefined,
    text: msg.text, sentAt: msg.sentAt, synced: false };
  messages.push(stored);
  seqByMsgId.set(msg.msgId, stored.seq);
  return { stored, duplicate: false };
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (data, isBinary) => {
    let msg;
    try {
      ({ msg } = wire.receive(ws, data, isBinary));
      byteCount.in += data.length;
    } catch (err) {
      // Bad frame: tell this client, keep the connection and everyone else running.
      return send(ws, { type: 'error', reason: 'could not decode message: ' + err.message });
    }

    switch (msg.type) {
      case 'register':
      case 'login': {
        let username = null;
        const user = users.get(msg.username); // undefined if no such user
        if (msg.type === 'login' && msg.token && tokens.has(msg.token)) username = tokens.get(msg.token);
        else if (msg.type === 'register' && msg.username && !users.has(msg.username) && msg.password) {
          const token = crypto.randomBytes(12).toString('hex');
          users.set(msg.username, { password: msg.password, token });
          tokens.set(token, msg.username);
          username = msg.username;
        } else if (msg.type === 'login' && user && typeof msg.password === 'string' && user.password === msg.password) {
          // The user must exist and a password must be given: otherwise an unknown
          // name with no password would compare undefined === undefined and "log in".
          username = msg.username;
        }
        if (!username) return send(ws, { type: 'auth_error', reason: 'Wrong username or password' });
        ws.username = username;
        send(ws, { type: 'auth_ok', username, token: users.get(username).token,
          groups: [...groups].filter(([, g]) => g.members.includes(username)).map(([id, g]) => ({ id, name: g.name })) });
        const missed = missedMessages(username, msg.lastSeq);
        for (const m of missed) send(ws, { ...m, synced: true });
        send(ws, { type: 'sync_done', count: missed.length });
        if (!online.has(username)) online.set(username, new Set());
        online.get(username).add(ws);
        return broadcastPresence();
      }
      case 'ping':
        return send(ws, { type: 'pong', t: msg.t });
    }

    if (!ws.username) return send(ws, { type: 'error', reason: 'log in first' });

    switch (msg.type) {
      case 'chat':
      case 'group_msg': {
        if (DROP_RATE && Math.random() < DROP_RATE) {
          console.log(`[DROP_RATE] pretending to lose ${msg.msgId} from ${ws.username}`);
          return; // no save, no ACK -> the client's retry timer will resend it
        }
        if (msg.type === 'chat' && !users.has(msg.to)) return send(ws, { type: 'error', reason: 'no such user' });
        if (msg.type === 'group_msg' && !groups.get(msg.groupId)?.members.includes(ws.username)) {
          return send(ws, { type: 'error', reason: 'not a member' });
        }
        const { stored, duplicate } = store(ws.username, msg);
        if (!duplicate) {
          const targets = stored.type === 'chat' ? [stored.to, stored.from] : groups.get(stored.groupId).members;
          for (const u of new Set(targets)) sendToUser(u, stored, ws); // not back to the sending socket
        }
        if (DROP_RATE && Math.random() < DROP_RATE / 2) {
          // Saved and delivered, but the ACK "gets lost": the client will retry
          // with the SAME msgId, and the duplicate filter above stops a 2nd copy.
          console.log(`[DROP_RATE] pretending the ACK for ${msg.msgId} was lost`);
          return;
        }
        return send(ws, { type: 'ack', msgId: stored.msgId, seq: stored.seq }); // ACK even for duplicates
      }
      case 'receipt': // recipient says "I got it" -> tell the sender "delivered"
        return sendToUser(msg.from, { type: 'delivered', msgId: msg.msgId, by: ws.username });
      case 'sync': {
        const missed = missedMessages(ws.username, msg.lastSeq);
        for (const m of missed) send(ws, { ...m, synced: true });
        return send(ws, { type: 'sync_done', count: missed.length });
      }
      case 'group_create': {
        const id = groups.size + 1;
        const members = [...new Set([ws.username, ...(msg.members || []).filter((u) => users.has(u))])];
        groups.set(id, { name: msg.name || 'Group', members });
        for (const u of members) sendToUser(u, { type: 'group_created', groupId: id, name: msg.name, members });
        return;
      }
      default:
        return send(ws, { type: 'error', reason: `type "${msg.type}" is server-to-client only` });
    }
  });

  ws.on('close', () => {
    if (ws.username && online.has(ws.username)) {
      online.get(ws.username).delete(ws);
      if (!online.get(ws.username).size) online.delete(ws.username);
      broadcastPresence();
    }
  });
  ws.on('error', () => {});
});

// Heartbeat: terminate sockets that stop answering (phone in airplane mode).
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 4000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`P2 test server on port ${PORT} | protocols: ${wire.MODE}${DROP_RATE ? ` | DROP_RATE ${DROP_RATE}` : ''}`);
  console.log(`Test page: http://localhost:${PORT}/`);
});

function shutdown() { clearInterval(heartbeat); for (const ws of wss.clients) ws.terminate(); server.close(); process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
