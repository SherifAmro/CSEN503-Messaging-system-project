// =====================================================================
// persistence.js  (Person 4) — METRIC: database persistence ON vs OFF
//
// Question: how much latency does saving every message to SQLite on disk
// add, compared with keeping messages only in memory?
//
// Method:
//   1. Start the team's real server (src/index.js) with PERSIST=on (disk),
//      then again with PERSIST=off (RAM). Nothing else changes.
//   2. Two clients log in: a sender and a receiver.
//   3. Sender sends N messages ONE AT A TIME (waits for each to arrive
//      before sending the next) so messages never queue behind each other.
//   4. For each message we record two times (both clients run in this
//      process, so they share one clock — no clock-sync error):
//        ack latency      : send -> server saved it -> ACK back to sender
//        delivery latency : send -> message arrives at the receiver
//   5. The first WARMUP messages are thrown away (cold caches, JIT).
//   6. Print mean / median / p95 / min / max and save CSV files.
//
// Run (in the server folder, after `npm install`; it starts the server itself,
// so stop any server already running):
//   node bench/persistence.js            -> 200 messages per mode
//   node bench/persistence.js 500        -> 500 messages per mode
//   node bench/persistence.js 200 64     -> 64-character messages
// Results are saved to docs/measurements/persistence.md and .csv files.
// =====================================================================

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const N = Number(process.argv[2]) || 200;
const SIZE = Number(process.argv[3]) || 100; // characters per message
const WARMUP = 20;
const SERVER = path.join(__dirname, '..', 'src', 'index.js');
const OUT_DIR = path.join(__dirname, '..', '..', 'docs', 'measurements');

function startServer(persist, port) {
  const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bench-')), 'chat.db');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER], {
      env: { ...process.env, PORT: String(port), PERSIST: persist ? 'on' : 'off', DB_FILE: dbFile },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => { if (String(d).includes('Server listening')) resolve(child); });
    child.on('exit', (c) => reject(new Error('server exited with code ' + c)));
  });
}

function client(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const handlers = [];
    ws.onmessage = (e) => { const m = JSON.parse(e.data); handlers.forEach((h) => h(m)); };
    ws.onerror = reject;
    ws.onopen = () => resolve({
      send: (o) => ws.send(JSON.stringify(o)),
      on: (h) => handlers.push(h),
      once(pred) {
        return new Promise((res) => {
          const h = (m) => { if (pred(m)) { handlers.splice(handlers.indexOf(h), 1); res(m); } };
          handlers.push(h);
        });
      },
      close: () => ws.close(),
    });
  });
}

async function login(url, username) {
  const c = await client(url);
  const done = c.once((m) => m.type === 'sync_done' || m.type === 'auth_error');
  c.send({ type: 'register', username, password: 'benchpass', lastSeq: 0 });
  await done;
  return c;
}

async function runMode(persist) {
  const port = 4600 + (persist ? 1 : 2);
  const server = await startServer(persist, port);
  const url = `ws://127.0.0.1:${port}`;
  const sender = await login(url, 'sender');
  const receiver = await login(url, 'receiver');

  const text = 'x'.repeat(SIZE);
  const rows = [];
  for (let i = 0; i < N + WARMUP; i++) {
    const msgId = `bench-${persist ? 'on' : 'off'}-${i}`;
    const acked = sender.once((m) => m.type === 'ack' && m.msgId === msgId);
    const arrived = receiver.once((m) => m.type === 'chat' && m.msgId === msgId);
    const t0 = performance.now();
    sender.send({ type: 'chat', msgId, to: 'receiver', text, sentAt: Date.now() });
    const [tAck, tArrive] = await Promise.all([
      acked.then(() => performance.now()),
      arrived.then(() => performance.now()),
    ]);
    if (i >= WARMUP) rows.push({ i: i - WARMUP + 1, ack: tAck - t0, delivery: tArrive - t0 });
  }

  sender.close(); receiver.close();
  server.kill('SIGTERM');
  return rows;
}

function stats(values) {
  const s = [...values].sort((a, b) => a - b);
  const pick = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return {
    mean: s.reduce((a, b) => a + b, 0) / s.length,
    median: pick(0.5),
    p95: pick(0.95),
    min: s[0],
    max: s[s.length - 1],
  };
}

const f = (x) => x.toFixed(3);

(async () => {
  console.log(`Persistence benchmark: ${N} messages per mode (+${WARMUP} warm-up), ${SIZE} chars each\n`);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const results = {};
  for (const persist of [true, false]) {
    const label = persist ? 'ON (SQLite on disk)' : 'OFF (in memory)';
    process.stdout.write(`Running persistence ${label} ... `);
    const rows = await runMode(persist);
    results[label] = { ack: stats(rows.map((r) => r.ack)), delivery: stats(rows.map((r) => r.delivery)) };
    const csv = 'message,ack_ms,delivery_ms\n' + rows.map((r) => `${r.i},${f(r.ack)},${f(r.delivery)}`).join('\n');
    fs.writeFileSync(path.join(OUT_DIR, `persistence-${persist ? 'on' : 'off'}.csv`), csv + '\n');
    console.log('done');
  }

  const lines = [
    `| Persistence | Latency type | Mean (ms) | Median (ms) | p95 (ms) | Min (ms) | Max (ms) |`,
    `|---|---|---|---|---|---|---|`,
  ];
  for (const [label, r] of Object.entries(results)) {
    for (const kind of ['delivery', 'ack']) {
      const s = r[kind];
      lines.push(`| ${label} | ${kind} | ${f(s.mean)} | ${f(s.median)} | ${f(s.p95)} | ${f(s.min)} | ${f(s.max)} |`);
    }
  }
  const [on, off] = Object.values(results);
  const extra = on.delivery.mean - off.delivery.mean;
  const summary =
    `\nPersistence adds ${f(extra)} ms to the mean delivery latency ` +
    `(${f(on.delivery.mean)} ms vs ${f(off.delivery.mean)} ms, ` +
    `${off.delivery.mean > 0 ? ((on.delivery.mean / off.delivery.mean - 1) * 100).toFixed(0) : '?'}% more).`;
  const table = lines.join('\n') + '\n' + summary + '\n';
  console.log('\n' + table);
  fs.writeFileSync(path.join(OUT_DIR, 'persistence.md'),
    `Setup: ${N} messages per mode after ${WARMUP} warm-up, ${SIZE}-char text, 1 sender + 1 receiver, ` +
    `JSON protocol, server and clients on the same laptop (${os.cpus()[0].model}, ${os.platform()}).\n\n` + table);
  console.log(`Saved CSV + summary to ${OUT_DIR}`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
