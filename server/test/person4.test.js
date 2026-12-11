// =====================================================================
// Automated tests for Person 4's parts, run against the team's REAL
// server (src/index.js) with a fresh database file each time. Each test
// copies one check the TA will do in the demo (see the grading rubric). Run:
//   cd server && npm run test:p4
// =====================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, stopServer, phone, loggedIn, sleep } = require('./helpers');
const { createStore } = require('../db/store');

const tmpDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'p4-')), 'chat.db');
let n = 0;
const id = () => `test-${process.pid}-${Date.now()}-${n++}`;

test('Registration: register, log in, wrong password rejected, no plain-text passwords', async () => {
  const dbFile = tmpDb();
  const srv = await startServer({ dbFile });
  try {
    const a = await loggedIn(srv.url, 'alice', { register: true, password: 'secret99' });
    await a.close();

    const ok = await loggedIn(srv.url, 'alice', { password: 'secret99' });
    assert.ok(ok.token);
    await ok.close();

    const bad = await phone(srv.url);
    bad.send({ type: 'login', username: 'alice', password: 'WRONG' });
    const reply = await bad.waitFor((m) => m.type === 'auth_ok' || m.type === 'auth_error');
    assert.equal(reply.type, 'auth_error');
    await bad.close();

    const row = new DatabaseSync(dbFile).prepare('SELECT * FROM users WHERE username = ?').get('alice');
    assert.notEqual(row.password_hash, 'secret99');
    assert.ok(!row.password_hash.includes('secret99'));
    assert.equal(row.password_hash.length, 64); // 32-byte scrypt hash in hex
  } finally { await stopServer(srv); }
});

test('Offline sync: B in airplane mode misses 3 messages, gets each exactly once on reconnect', async () => {
  const srv = await startServer({ dbFile: tmpDb() });
  try {
    const a = await loggedIn(srv.url, 'phoneA', { register: true });
    let b = await loggedIn(srv.url, 'phoneB', { register: true });

    a.send({ type: 'chat', msgId: id(), to: 'phoneB', text: 'before', sentAt: Date.now() });
    const first = await b.waitFor((m) => m.type === 'chat' && m.text === 'before');
    const lastSeq = first.seq;          // what B's syncClient would remember
    const token = b.token;
    await b.close();                    // "airplane mode"

    for (const t of ['1', '2', '3']) {
      a.send({ type: 'chat', msgId: id(), to: 'phoneB', text: t, sentAt: Date.now() });
      await a.waitFor((m) => m.type === 'ack' && m.seq > lastSeq + Number(t) - 1);
    }

    b = await loggedIn(srv.url, 'phoneB', { token, lastSeq }); // back online, auto re-login
    const resent = b.inbox.filter((m) => m.type === 'chat');
    assert.deepEqual(resent.map((m) => m.text), ['1', '2', '3']); // no gaps, no repeats, in order
    assert.ok(resent.every((m) => m.synced === true)); // marked as old messages being resent
    assert.equal(b.inbox.find((m) => m.type === 'sync_done').count, 3);
    await a.close(); await b.close();
  } finally { await stopServer(srv); }
});

test('Second device: logging in elsewhere shows the full history', async () => {
  const srv = await startServer({ dbFile: tmpDb() });
  try {
    const a = await loggedIn(srv.url, 'user1', { register: true });
    const b = await loggedIn(srv.url, 'user2', { register: true });
    a.send({ type: 'chat', msgId: id(), to: 'user2', text: 'hi user2', sentAt: Date.now() });
    await b.waitFor((m) => m.text === 'hi user2');
    b.send({ type: 'chat', msgId: id(), to: 'user1', text: 'hi user1', sentAt: Date.now() });
    await a.waitFor((m) => m.text === 'hi user1');

    const laptop = await loggedIn(srv.url, 'user2', { lastSeq: 0 }); // new device starts at 0
    const texts = laptop.inbox.filter((m) => m.type === 'chat').map((m) => m.text);
    assert.deepEqual(texts, ['hi user2', 'hi user1']); // received AND sent messages
    await a.close(); await b.close(); await laptop.close();
  } finally { await stopServer(srv); }
});

test('No duplicates: the same msgId sent twice (retry) is stored and delivered once', async () => {
  const srv = await startServer({ dbFile: tmpDb() });
  try {
    const a = await loggedIn(srv.url, 'retry1', { register: true });
    const b = await loggedIn(srv.url, 'retry2', { register: true });
    const msg = { type: 'chat', msgId: id(), to: 'retry2', text: 'once', sentAt: Date.now() };
    a.send(msg);
    a.send(msg); // simulate Person 2's retry after a lost ACK
    // Wait until BOTH ACKs have arrived (no fixed guess about how long the disk takes)...
    await a.waitFor(() => a.inbox.filter((m) => m.type === 'ack').length === 2);
    await b.waitFor((m) => m.text === 'once');
    await sleep(200); // ...then give a wrongly-forwarded 2nd copy time to show up
    const acks = a.inbox.filter((m) => m.type === 'ack');
    assert.equal(acks.length, 2);               // both attempts ACKed...
    assert.equal(acks[0].seq, acks[1].seq);     // ...with the same seq
    assert.equal(b.inbox.filter((m) => m.text === 'once').length, 1); // delivered once
    await a.close(); await b.close();
  } finally { await stopServer(srv); }
});

test('Restart: no accepted (ACKed) message is lost when the server restarts', async () => {
  const dbFile = tmpDb();
  let srv = await startServer({ dbFile });
  try {
    const a = await loggedIn(srv.url, 'restart1', { register: true });
    await (await loggedIn(srv.url, 'restart2', { register: true })).close();
    for (let i = 1; i <= 10; i++) {
      a.send({ type: 'chat', msgId: id(), to: 'restart2', text: `#${i}`, sentAt: Date.now() });
    }
    await a.waitFor(() => a.inbox.filter((m) => m.type === 'ack').length === 10);
  } finally { await stopServer(srv); }

  srv = await startServer({ dbFile, port: srv.port }); // same DB file
  try {
    const b = await loggedIn(srv.url, 'restart2', { password: 'pass1234' });
    const texts = b.inbox.filter((m) => m.type === 'chat').map((m) => m.text);
    assert.deepEqual(texts, Array.from({ length: 10 }, (_, i) => `#${i + 1}`));
    await b.close();
  } finally { await stopServer(srv); }
});

test('Group sync: offline member gets every missed group message exactly once', async () => {
  const srv = await startServer({ dbFile: tmpDb() });
  try {
    const a = await loggedIn(srv.url, 'grp1', { register: true });
    let b = await loggedIn(srv.url, 'grp2', { register: true });
    const c = await loggedIn(srv.url, 'grp3', { register: true });
    a.send({ type: 'group_create', name: 'team', members: ['grp2', 'grp3'] });
    const { groupId } = await b.waitFor((m) => m.type === 'group_created');
    const token = b.token;
    await b.close();

    for (const t of ['g-a', 'g-b']) {
      a.send({ type: 'group_msg', msgId: id(), groupId, text: t, sentAt: Date.now() });
    }
    await c.waitFor((m) => m.text === 'g-b');

    b = await loggedIn(srv.url, 'grp2', { token, lastSeq: 0 });
    const texts = b.inbox.filter((m) => m.type === 'group_msg').map((m) => m.text);
    assert.deepEqual(texts, ['g-a', 'g-b']);
    assert.ok(b.inbox.filter((m) => m.type === 'chat').length === 0); // not mixed into 1-to-1
    await a.close(); await b.close(); await c.close();
  } finally { await stopServer(srv); }
});

test('Special characters survive the database unchanged', async () => {
  const srv = await startServer({ dbFile: tmpDb() });
  try {
    const a = await loggedIn(srv.url, 'spec1', { register: true });
    await (await loggedIn(srv.url, 'spec2', { register: true })).close();
    const tricky = 'مرحبا "quotes" {braces} | pipe \\ backslash \\n literal\nreal newline\ttab 😀';
    a.send({ type: 'chat', msgId: id(), to: 'spec2', text: tricky, sentAt: Date.now() });
    await a.waitFor((m) => m.type === 'ack');
    const b = await loggedIn(srv.url, 'spec2');
    assert.equal(b.inbox.find((m) => m.type === 'chat').text, tricky);
    await a.close(); await b.close();
  } finally { await stopServer(srv); }
});

test('Metrics: connection count goes up and down live, page updates by itself', async () => {
  const srv = await startServer({ persist: false });
  const base = `http://127.0.0.1:${srv.port}`;
  const stats = async () => (await fetch(`${base}/stats`)).json(); // Person 1's numbers
  // Ask again every 20 ms (up to 2 s) instead of guessing one fixed wait.
  const connectionsBecome = async (n) => {
    for (let i = 0; i < 100 && (await stats()).activeConnections !== n; i++) await sleep(20);
    return (await stats()).activeConnections;
  };
  try {
    const p1 = await phone(srv.url);
    const p2 = await phone(srv.url);
    assert.equal(await connectionsBecome(2), 2);
    await p1.close();
    assert.equal(await connectionsBecome(1), 1);
    await p2.close();

    const page = await (await fetch(`${base}/metrics`)).text();
    assert.ok(page.includes("new EventSource('/metrics/stream')"));

    // The stream pushes a snapshot right away and then every second.
    const ctrl = new AbortController();
    const res = await fetch(`${base}/metrics/stream`, { signal: ctrl.signal });
    assert.equal(res.headers.get('content-type'), 'text/event-stream');
    const reader = res.body.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    assert.ok(first.startsWith('data: '));
    assert.ok('activeConnections' in JSON.parse(first.slice(6)));
    ctrl.abort();
  } finally { await stopServer(srv); }
});

test('Store: missed messages are only the newer ones, oldest first, groups included', () => {
  const store = createStore({ persist: false });
  for (const u of ['ann', 'bob', 'cat', 'dan']) store.createUser(u, 'hash', 'salt');
  const groupId = store.createGroup('team', 'ann', ['bob']);
  const save = (msgId, from, to, gid = null) =>
    store.saveMessage({ msgId, from, to, groupId: gid, text: msgId, sentAt: 1 }).message;

  const m1 = save('m1', 'ann', 'bob');           // ann sent it
  save('m2', 'bob', 'ann');                      // ann received it
  save('m3', 'cat', 'dan');                      // not ann's business
  save('g1', 'bob', null, groupId);              // ann's group

  // The same call Person 1's hooks.js makes after login and on `sync`.
  assert.deepEqual(store.getMessagesSince('ann', 0).map((m) => m.msgId), ['m1', 'm2', 'g1']);
  assert.deepEqual(store.getMessagesSince('ann', m1.seq).map((m) => m.msgId), ['m2', 'g1']);
  assert.deepEqual(store.getMessagesSince('dan', 999), []);
  // A retry with the same msgId is not stored twice and keeps its seq.
  const again = store.saveMessage({ msgId: 'm1', from: 'ann', to: 'bob', text: 'm1' });
  assert.equal(again.duplicate, true);
  assert.equal(again.message.seq, m1.seq);
  store.close();
});

test('Auto re-login with the saved token works; a fake token does not', async () => {
  const srv = await startServer({ dbFile: tmpDb() });
  try {
    const first = await loggedIn(srv.url, 'tokenUser', { register: true });
    await first.close();
    const again = await loggedIn(srv.url, 'tokenUser', { token: first.token }); // no password
    assert.equal(again.inbox.find((m) => m.type === 'auth_ok').username, 'tokenUser');
    await again.close();

    const fake = await phone(srv.url);
    fake.send({ type: 'login', username: 'tokenUser', token: 'not-a-real-token' });
    const reply = await fake.waitFor((m) => m.type === 'auth_ok' || m.type === 'auth_error');
    assert.equal(reply.type, 'auth_error');
    await fake.close();
  } finally { await stopServer(srv); }
});

test('Groups and their members survive a server restart', async () => {
  const dbFile = tmpDb();
  let srv = await startServer({ dbFile });
  try {
    const a = await loggedIn(srv.url, 'keep1', { register: true });
    await (await loggedIn(srv.url, 'keep2', { register: true })).close();
    a.send({ type: 'group_create', name: 'still here', members: ['keep2', 'nobody_registered'] });
    const created = await a.waitFor((m) => m.type === 'group_created');
    assert.deepEqual(created.members.sort(), ['keep1', 'keep2']); // unknown name skipped
    a.send({ type: 'group_msg', msgId: id(), groupId: created.groupId, text: 'before restart', sentAt: Date.now() });
    await a.waitFor((m) => m.type === 'ack');
    await a.close();
  } finally { await stopServer(srv); }

  srv = await startServer({ dbFile, port: srv.port });
  try {
    const b = await loggedIn(srv.url, 'keep2', { password: 'pass1234' });
    const group = b.inbox.find((m) => m.type === 'group_created'); // sent at login
    assert.equal(group.name, 'still here');
    assert.deepEqual(group.members.sort(), ['keep1', 'keep2']);
    assert.equal(b.inbox.find((m) => m.type === 'group_msg').text, 'before restart');
    await b.close();
  } finally { await stopServer(srv); }
});
