// =====================================================================
// protocol-bench.mjs  (Person 2) — METRIC: Protocol A (JSON) vs Protocol B (binary)
//
// Measures three things:
//   1. SIZE    bytes on the wire for typical messages (exact, no randomness)
//   2. LATENCY time for a chat message to go phone -> server -> phone, over
//              real WebSockets, 200 messages per protocol (after 20 warm-up)
//   3. CPU     time to encode + decode one message (average over 50 000)
//
// Method notes (put these in the report):
//   - Same server, same machine, same message text for both protocols.
//   - Messages are sent one at a time (wait for arrival before the next),
//     so they never queue behind each other.
//   - Sender and receiver run in this one process, so they share one clock.
//
// Run (after `cd server && npm install`), from the repo root:
//   node bench/protocol-bench.mjs           -> 200 messages per protocol
//   node bench/protocol-bench.mjs 500       -> 500 messages per protocol
// =====================================================================

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCodec } from '../protocol/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const N = Number(process.argv[2]) || 200;
const WARMUP = 20;
const PORT = 4777;
const OUT = path.join(HERE, 'results');
const f = (x, d = 3) => x.toFixed(d);

const json = getCodec('json');
const bin = getCodec('binary');
const TS = 1764612345678;
const id = 'a3f9c2e17b4d40c8a1e5f6b7c8d9e0f1'; // a real-looking 32-hex msgId
const english100 = 'Hey, are we still meeting at the library at 4? I finished the report draft and pushed it to GitHub.';
const arabic = 'تمام، هشوفك في المكتبة الساعة ٤ إن شاء الله';

// ---------------------------------------------------------------- 1. SIZE
const SAMPLES = [
  ['chat, short text ("ok")', { type: 'chat', seq: 1532, msgId: id, from: 'mariam', to: 'omar', text: 'ok', sentAt: TS, synced: false }],
  ['chat, 100-char English', { type: 'chat', seq: 1532, msgId: id, from: 'mariam', to: 'omar', text: english100, sentAt: TS, synced: false }],
  ['chat, Arabic text', { type: 'chat', seq: 1532, msgId: id, from: 'mariam', to: 'omar', text: arabic, sentAt: TS, synced: false }],
  ['chat, 1000-char text', { type: 'chat', seq: 1532, msgId: id, from: 'mariam', to: 'omar', text: english100.repeat(10), sentAt: TS, synced: false }],
  ['group_msg, 100-char', { type: 'group_msg', seq: 1533, msgId: id, from: 'salma', groupId: 4, text: english100, sentAt: TS, synced: false }],
  ['ack', { type: 'ack', msgId: id, seq: 1532 }],
  ['login (token)', { type: 'login', username: 'mariam', password: null, token: 'c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4', lastSeq: 1500 }],
  ['presence, 4 users', { type: 'presence', users: ['mariam', 'omar', 'youssef', 'salma'].map((u, i) => ({ username: u, online: i < 3 })) }],
  ['ping', { type: 'ping', t: TS }],
];
const sizeRows = SAMPLES.map(([label, msg]) => {
  const a = json.size(json.encode(msg));
  const b = bin.size(bin.encode(msg));
  return { label, a, b, saving: (1 - b / a) * 100 };
});

// ---------------------------------------------------------------- 3. CPU
function cpu(codec, msg, iterations = 50000) {
  for (let i = 0; i < 2000; i++) codec.decode(codec.encode(msg)); // warm up
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) codec.decode(codec.encode(msg));
  return ((performance.now() - t0) / iterations) * 1000; // microseconds
}
const cpuMsg = SAMPLES[1][1];
const cpuRows = { json: cpu(json, cpuMsg), binary: cpu(bin, cpuMsg) };

// ---------------------------------------------------------------- 2. LATENCY
function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(HERE, '..', 'server', 'p2-test-server.js')], {
      env: { ...process.env, PORT: String(PORT), PROTOCOL: 'auto', DROP_RATE: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => { if (String(d).includes('P2 test server')) resolve(child); });
    child.on('exit', (c) => reject(new Error('server exited ' + c)));
  });
}

function rawClient(codec, username) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
    ws.binaryType = 'arraybuffer';
    const waiters = [];
    ws.onmessage = (e) => {
      const m = codec.decode(e.data);
      for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); }
    };
    ws.onerror = reject;
    const c = {
      send: (m) => ws.send(codec.encode(m)),
      wait: (pred) => new Promise((res) => waiters.push({ pred, res })),
      close: () => ws.close(),
    };
    ws.onopen = async () => {
      const ok = c.wait((m) => m.type === 'sync_done');
      c.send({ type: 'register', username, password: 'bench', lastSeq: 0 });
      await ok;
      resolve(c);
    };
  });
}

async function latency(name) {
  const codec = getCodec(name);
  const sender = await rawClient(codec, `send_${name}`);
  const receiver = await rawClient(codec, `recv_${name}`);
  const rows = [];
  for (let i = 0; i < N + WARMUP; i++) {
    const msgId = `${name}-${i}-${id}`;
    const acked = sender.wait((m) => m.type === 'ack' && m.msgId === msgId);
    const arrived = receiver.wait((m) => m.type === 'chat' && m.msgId === msgId);
    const t0 = performance.now();
    sender.send({ type: 'chat', msgId, to: `recv_${name}`, text: english100, sentAt: Date.now() });
    const [ta, td] = await Promise.all([acked.then(() => performance.now()), arrived.then(() => performance.now())]);
    if (i >= WARMUP) rows.push({ i: i - WARMUP + 1, ack: ta - t0, delivery: td - t0 });
  }
  sender.close(); receiver.close();
  return rows;
}

function summary(values) {
  const s = [...values].sort((a, b) => a - b);
  const at = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { mean: s.reduce((a, b) => a + b, 0) / s.length, median: at(0.5), p95: at(0.95), min: s[0], max: s[s.length - 1] };
}

// ---------------------------------------------------------------- run + report
console.log(`Protocol benchmark: ${N} messages per protocol (+${WARMUP} warm-up)\n`);
const server = await startServer();
const lat = {};
try {
  for (const name of ['json', 'binary']) {
    process.stdout.write(`latency ${name} ... `);
    lat[name] = await latency(name);
    console.log('done');
  }
} finally { server.kill('SIGTERM'); }

fs.mkdirSync(OUT, { recursive: true });
for (const name of ['json', 'binary']) {
  fs.writeFileSync(path.join(OUT, `protocol-${name}-latency.csv`),
    'message,ack_ms,delivery_ms\n' + lat[name].map((r) => `${r.i},${f(r.ack)},${f(r.delivery)}`).join('\n') + '\n');
}

let md = `Setup: ${N} chat messages per protocol after ${WARMUP} warm-up, 100-character text, 1 sender + 1 receiver, `
  + `server and clients on the same machine (${os.cpus()[0].model}, ${os.platform()}), Node ${process.version}.\n\n`;
md += `### 1. Message size (bytes on the wire)\n\n| Message | Protocol A: JSON | Protocol B: binary | B saves |\n|---|---|---|---|\n`;
for (const r of sizeRows) md += `| ${r.label} | ${r.a} | ${r.b} | ${f(r.saving, 0)}% |\n`;
md += `\n### 2. Latency (ms, send -> receiver gets it)\n\n| Protocol | Mean | Median | p95 | Min | Max | Mean ACK time |\n|---|---|---|---|---|---|---|\n`;
for (const name of ['json', 'binary']) {
  const d = summary(lat[name].map((r) => r.delivery));
  const a = summary(lat[name].map((r) => r.ack));
  md += `| ${name === 'json' ? 'A: JSON' : 'B: binary'} | ${f(d.mean)} | ${f(d.median)} | ${f(d.p95)} | ${f(d.min)} | ${f(d.max)} | ${f(a.mean)} |\n`;
}
md += `\n### 3. CPU time to encode + decode one 100-char chat message\n\n| Protocol | Microseconds |\n|---|---|\n`
  + `| A: JSON | ${f(cpuRows.json, 2)} |\n| B: binary | ${f(cpuRows.binary, 2)} |\n`;

console.log('\n' + md);
fs.writeFileSync(path.join(OUT, 'protocol-summary.md'), md);
console.log(`Saved to ${OUT}`);
process.exit(0);
