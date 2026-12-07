// Person 2 integration tests: both protocols end to end, with the REAL
// client code (Person 3's client/src/net/connection.js with Person 2's
// sendReliable / resendPending / heartbeat) talking to p2-test-server.js.
//
// Run: cd server && npm install && npm run test:p2      (Node 22.13+)
// Works on Windows, macOS and Linux. Takes about 40 s (the heartbeat test
// waits for a dead connection to be noticed).

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { createConnection } from '../../client/src/net/connection.js';
import { getCodec } from '../../protocol/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, '..', 'p2-test-server.js');
let nextPort = 3600;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(20); }
  assert.fail(`timed out waiting for: ${what}`);
}

// Start p2-test-server.js on a free port and wait until it listens.
async function startServer(env = {}) {
  const port = nextPort++;
  const child = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  await until(() => log.includes(String(port)), 5000, 'server to start');
  return { port, log: () => log, stop: () => new Promise((r) => { child.on('exit', r); child.kill(); }) };
}

// A test phone that behaves like Person 3's App.jsx: on every connect it logs
// in (register the first time, then its token + lastSeq); on auth_ok it calls
// resendPending(); it sends a receipt for every chat it shows.
function phone(port, username, protocol) {
  // connection.js builds its URL from the page address, like in a browser.
  globalThis.window = { location: { protocol: 'http:', host: `127.0.0.1:${port}` } };
  const p = { username, got: [], acks: [], errors: [], authed: 0, token: null, lastSeq: 0, syncDone: 0 };
  p.conn = createConnection({
    protocol,
    onStatus: (s) => {
      if (s !== 'open') return;
      p.conn.send(p.token
        ? { type: 'login', username, password: null, token: p.token, lastSeq: p.lastSeq }
        : { type: 'register', username, password: 'pw', token: null, lastSeq: 0 });
    },
    onMessage: (m) => {
      if (m.type === 'auth_ok') { p.token = m.token; p.authed++; p.conn.resendPending(); }
      if (m.type === 'chat' || m.type === 'group_msg') {
        p.lastSeq = Math.max(p.lastSeq, m.seq || 0);
        if (!p.got.some((x) => x.msgId === m.msgId)) p.got.push(m); // ignore msgIds already shown, like the app
        p.conn.send({ type: 'receipt', msgId: m.msgId, from: m.from });
      }
      if (m.type === 'ack') p.acks.push(m);
      if (m.type === 'sync_done') p.syncDone++;
      if (m.type === 'error') p.errors.push(m.reason);
    },
  });
  return p;
}

let counter = 0;
const chat = (to, text) => ({ type: 'chat', seq: null, msgId: `t${++counter}-${Date.now()}`, from: null, to, text, sentAt: Date.now(), synced: false });
const texts = (p) => p.got.map((m) => m.text);
const SPECIAL = 'مرحبا "x" {y} | \\ tab\there\nnew line 👋 ✓✓';

for (const protocol of ['json', 'binary']) {
  test(`${protocol}: special characters and a burst of 10 arrive exactly as typed, once each, in order`, async () => {
    const srv = await startServer();
    const a = phone(srv.port, 'alice', protocol), b = phone(srv.port, 'bob', protocol);
    try {
      await until(() => a.authed && b.authed, 5000, 'both logged in');
      const sent = [SPECIAL, ...Array.from({ length: 10 }, (_, i) => String(i + 1))];
      for (const t of sent) assert.equal(a.conn.sendReliable(chat('bob', t)), true);
      await until(() => b.got.length === sent.length && a.conn.pendingCount() === 0, 5000, 'all delivered and ACKed');
      assert.deepEqual(texts(b), sent);
    } finally { a.conn.close(); b.conn.close(); await srv.stop(); }
  });
}

test('both protocols at once: a JSON phone and a binary phone chat with each other', async () => {
  const srv = await startServer();
  const a = phone(srv.port, 'alice', 'json'), b = phone(srv.port, 'bob', 'binary');
  try {
    await until(() => a.authed && b.authed, 5000, 'both logged in');
    a.conn.sendReliable(chat('bob', SPECIAL));
    b.conn.sendReliable(chat('alice', 'reply from binary'));
    await until(() => b.got.length === 1 && a.got.length === 1, 5000, 'both messages');
    assert.equal(b.got[0].text, SPECIAL);
    assert.equal(a.got[0].text, 'reply from binary');
  } finally { a.conn.close(); b.conn.close(); await srv.stop(); }
});

for (const protocol of ['json', 'binary']) {
  test(`${protocol}: with 30% of messages and some ACKs lost, retry gives no gaps and no repeats`, async () => {
    const srv = await startServer({ DROP_RATE: '0.3' });
    const a = phone(srv.port, 'alice', protocol), b = phone(srv.port, 'bob', protocol);
    try {
      await until(() => a.authed && b.authed, 5000, 'both logged in');
      const sent = Array.from({ length: 20 }, (_, i) => `m${i + 1}`);
      for (const t of sent) a.conn.sendReliable(chat('bob', t));
      await until(() => b.got.length === 20 && a.conn.pendingCount() === 0, 30000, 'all 20 delivered and ACKed');
      assert.deepEqual([...texts(b)].sort(), [...sent].sort(), 'each exactly once');
      assert.ok(srv.log().includes('[DROP_RATE]'), 'the server really lost some');
    } finally { a.conn.close(); b.conn.close(); await srv.stop(); }
  });
}

test('offline receiver: bob misses 3 messages and gets each exactly once when he logs in again', async () => {
  const srv = await startServer();
  const a = phone(srv.port, 'alice', 'binary');
  let b = phone(srv.port, 'bob', 'json');
  try {
    await until(() => a.authed && b.authed, 5000, 'both logged in');
    const { token, lastSeq } = b;
    b.conn.close(); // bob goes offline
    for (const t of ['o1', 'o2', 'o3']) a.conn.sendReliable(chat('bob', t));
    await until(() => a.conn.pendingCount() === 0, 5000, 'server saved all 3');
    b = phone(srv.port, 'bob', 'json');
    b.token = token; b.lastSeq = lastSeq; // log in again with token + lastSeq
    await until(() => b.syncDone === 1, 5000, 'sync_done');
    assert.deepEqual(texts(b), ['o1', 'o2', 'o3']);
    assert.ok(b.got.every((m) => m.synced === true));
  } finally { a.conn.close(); b.conn.close(); await srv.stop(); }
});

test('PROTOCOL=json: a binary frame gets an error, and the same socket keeps working', async () => {
  const srv = await startServer({ PROTOCOL: 'json' });
  const replies = [];
  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/`);
  ws.binaryType = 'arraybuffer';
  ws.onmessage = (e) => replies.push(e.data);
  try {
    await until(() => ws.readyState === WebSocket.OPEN, 5000, 'socket open');
    ws.send(getCodec('binary').encode({ type: 'ping', t: 1 }));  // Protocol B frame: not allowed here
    await until(() => replies.length === 1, 5000, 'error reply');
    assert.equal(typeof replies[0], 'string', 'reply is a JSON text frame');
    assert.equal(JSON.parse(replies[0]).type, 'error');
    ws.send(getCodec('json').encode({ type: 'ping', t: 2 }));    // Protocol A on the same socket
    await until(() => replies.length === 2, 5000, 'pong');
    assert.deepEqual(JSON.parse(replies[1]), { type: 'pong', t: 2 });
  } finally { ws.close(); await srv.stop(); }
});

test('login for an unknown user with no password is refused, and the server keeps running', async () => {
  const srv = await startServer();
  const replies = [];
  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/`);
  ws.onmessage = (e) => replies.push(JSON.parse(e.data));
  try {
    await until(() => ws.readyState === WebSocket.OPEN, 5000, 'socket open');
    ws.send(JSON.stringify({ type: 'login', username: 'ghost', lastSeq: 0 })); // no password field at all
    await until(() => replies.length === 1, 5000, 'reply');
    assert.equal(replies[0].type, 'auth_error');
    const a = phone(srv.port, 'alice', 'json'); // the server is still up for everyone else
    await until(() => a.authed === 1, 5000, 'another user can still register');
    a.conn.close();
  } finally { ws.close(); await srv.stop(); }
});

// ---------- Fake server: things the test server can't do on purpose ----------
// It logs anyone in, can drop the first ACK, can stop answering pings, and can
// be shut down and restarted on the same port (accounts don't matter here).
function fakeServer(port, opts = {}) {
  const json = getCodec('json');
  const s = { chats: [], pings: new Map(), sockets: 0, answerPings: true, dropFirstAck: !!opts.dropFirstAck };
  s.wss = new WebSocketServer({ port });
  s.wss.on('connection', (ws) => {
    const id = ++s.sockets; s.pings.set(id, 0);
    ws.on('message', (data) => {
      const m = json.decode(data.toString());
      if (m.type === 'register' || m.type === 'login') ws.send(json.encode({ type: 'auth_ok', username: m.username, token: 't', groups: [] }));
      if (m.type === 'ping') { s.pings.set(id, s.pings.get(id) + 1); if (s.answerPings) ws.send(json.encode({ type: 'pong', t: m.t })); }
      if (m.type === 'chat') {
        s.chats.push({ msgId: m.msgId, text: m.text, at: Date.now() });
        if (s.dropFirstAck) { s.dropFirstAck = false; return; }
        ws.send(json.encode({ type: 'ack', msgId: m.msgId, seq: s.chats.length }));
      }
    });
  });
  s.close = () => new Promise((r) => { for (const c of s.wss.clients) c.terminate(); s.wss.close(r); });
  return s;
}

test('lost ACK: the message is sent again after 3 s with the SAME msgId', async () => {
  const port = nextPort++;
  const fake = fakeServer(port, { dropFirstAck: true });
  const a = phone(port, 'alice', 'json');
  try {
    await until(() => a.authed, 5000, 'logged in');
    const msg = chat('bob', 'my first ack gets lost');
    a.conn.sendReliable(msg);
    await until(() => a.conn.pendingCount() === 0, 6000, 'the second ack');
    assert.equal(fake.chats.length, 2);
    assert.ok(fake.chats.every((c) => c.msgId === msg.msgId));
    const gap = fake.chats[1].at - fake.chats[0].at;
    assert.ok(gap >= 2900 && gap < 3600, `resent after ${gap} ms`);
  } finally { a.conn.close(); await fake.close(); }
});

test('server restart: messages typed while it is down are kept and sent after login, in order', async () => {
  const port = nextPort++;
  let fake = fakeServer(port);
  const a = phone(port, 'alice', 'json');
  try {
    await until(() => a.authed === 1, 5000, 'logged in');
    await fake.close();
    await sleep(300);
    assert.equal(a.conn.sendReliable(chat('bob', 'd1')), false, 'returns false while offline');
    assert.equal(a.conn.sendReliable(chat('bob', 'd2')), false);
    fake = fakeServer(port);
    await until(() => a.authed === 2, 15000, 'reconnected and logged in again');
    await until(() => a.conn.pendingCount() === 0, 5000, 'both ACKed');
    assert.deepEqual(fake.chats.map((c) => c.text), ['d1', 'd2']);
  } finally { a.conn.close(); await fake.close(); }
});

test('heartbeat: no pong for 10 s -> reconnect, and only one ping timer afterwards', async () => {
  const port = nextPort++;
  const fake = fakeServer(port);
  const a = phone(port, 'alice', 'json');
  try {
    await until(() => a.authed === 1, 5000, 'logged in');
    fake.answerPings = false; // the connection looks open but is dead
    await until(() => a.authed === 2, 20000, 'dropped the dead socket and logged in again');
    fake.answerPings = true;
    await sleep(11000);
    const pingsOnNewSocket = fake.pings.get(fake.sockets);
    assert.ok(pingsOnNewSocket >= 2 && pingsOnNewSocket <= 3, `${pingsOnNewSocket} pings in 11 s (one timer = 2)`);
  } finally { a.conn.close(); await fake.close(); }
});
