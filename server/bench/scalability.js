/**
 * Scalability measurement (Person 1's metric).
 *
 * Question: does message latency grow when more clients are connected
 * and sending at the same time?
 *
 * Method, for 1, 2, 3 and 4 simultaneous clients:
 *   - Each client logs in, then sends N chat messages, one every INTERVAL ms,
 *     all clients at the same time.
 *   - Client i sends to client i+1 (the last one sends to the first), so
 *     every client both sends and receives. With 1 client it sends to itself.
 *   - Latency = time the recipient receives the message - time it was sent.
 *     All clients run in this one process, so both times come from the same
 *     clock (performance.now(), sub-millisecond), with no clock-sync error.
 *   - Lost = messages sent but never received within the wait time.
 *
 * Usage (server must already be running):
 *   node bench/scalability.js [serverUrl] [messagesPerClient] [json|binary]
 *   node bench/scalability.js ws://localhost:3000 200 json
 *
 * Results are printed and saved to docs/measurements/scalability-<protocol>.csv/.md
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const WebSocket = require("ws");
const { getCodec } = require("../../protocol/index.js");

const URL = process.argv[2] || "ws://localhost:3000";
const N = Number(process.argv[3]) || 200;
const codec = getCodec(process.argv[4] || "json");
const INTERVAL_MS = 10;   // gap between two messages from the same client
const WAIT_MS = 3000;     // how long to wait for late messages after sending
const CLIENT_COUNTS = [1, 2, 3, 4];
const OUT_DIR = path.join(__dirname, "..", "..", "docs", "measurements");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Open a socket, log in, and resolve once the server says auth_ok.
function connect(username, latencies, sendTimes) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    ws.on("error", reject);
    ws.on("open", () => {
      // Every run uses new names, so each client registers a new account.
      // A large lastSeq means "I already have everything", so the server
      // does not resend old messages from earlier runs into our numbers.
      ws.send(codec.encode({ type: "register", username, password: "bench1234", lastSeq: 1e12 }));
    });
    ws.on("message", (raw) => {
      const msg = codec.decode(raw);
      if (msg.type === "auth_ok") resolve(ws);
      if (msg.type === "auth_error") reject(new Error(`login failed for ${username}: ${msg.reason}`));
      if (msg.type === "chat" && sendTimes.has(msg.msgId)) {
        latencies.push(performance.now() - sendTimes.get(msg.msgId));
        sendTimes.delete(msg.msgId); // count each message once
      }
    });
  });
}

async function runRound(clientCount) {
  const runId = Date.now();
  const names = Array.from({ length: clientCount }, (_, i) => `bench${runId}_${i}`);
  const latencies = [];
  const sendTimes = new Map(); // msgId -> performance.now() when sent

  const sockets = [];
  for (const name of names) sockets.push(await connect(name, latencies, sendTimes));
  await sleep(200); // let login traffic (presence etc.) settle

  // All clients send at the same time, each at its own steady pace.
  await Promise.all(
    sockets.map(async (ws, i) => {
      const to = names[(i + 1) % clientCount];
      for (let k = 0; k < N; k++) {
        const msgId = `${names[i]}-${k}`;
        sendTimes.set(msgId, performance.now());
        ws.send(codec.encode({ type: "chat", msgId, to, text: `bench ${k}`, sentAt: Date.now() }));
        await sleep(INTERVAL_MS);
      }
    })
  );

  await sleep(WAIT_MS);
  for (const ws of sockets) ws.close();
  await sleep(200);

  return summarize(clientCount, clientCount * N, latencies);
}

function summarize(clients, sent, latencies) {
  const sorted = [...latencies].sort((a, b) => a - b);
  const pick = (p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : NaN);
  const avg = sorted.reduce((sum, x) => sum + x, 0) / (sorted.length || 1);
  return {
    clients,
    sent,
    received: sorted.length,
    lost: sent - sorted.length,
    avgMs: avg,
    medianMs: pick(0.5),
    p95Ms: pick(0.95),
    maxMs: sorted.length ? sorted[sorted.length - 1] : NaN,
  };
}

function save(rows) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const ms = (x) => x.toFixed(2);

  const csv = ["clients,sent,received,lost,avg_ms,median_ms,p95_ms,max_ms"]
    .concat(rows.map((r) => [r.clients, r.sent, r.received, r.lost, ms(r.avgMs), ms(r.medianMs), ms(r.p95Ms), ms(r.maxMs)].join(",")))
    .join("\n");
  // One file per protocol, so a binary run doesn't overwrite a JSON run.
  const base = path.join(OUT_DIR, `scalability-${codec.name}`);
  fs.writeFileSync(`${base}.csv`, csv + "\n");

  const md = [
    "# Scalability: latency vs number of connected clients",
    "",
    `- Date: ${stamp}`,
    `- Server: ${URL}`,
    `- Protocol: ${codec.name}, ${N} messages per client, one every ${INTERVAL_MS} ms, all clients sending at once`,
    `- Machine: ${os.cpus()[0].model}, ${os.platform()} ${os.release()}, Node ${process.version}`,
    "- Latency = receive time - send time, same clock (all clients in one process)",
    "",
    "| Clients | Sent | Received | Lost | Avg (ms) | Median (ms) | 95th pct (ms) | Max (ms) |",
    "|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.clients} | ${r.sent} | ${r.received} | ${r.lost} | ${ms(r.avgMs)} | ${ms(r.medianMs)} | ${ms(r.p95Ms)} | ${ms(r.maxMs)} |`),
    "",
  ].join("\n");
  fs.writeFileSync(`${base}.md`, md);
  return md;
}

async function main() {
  console.log(`Scalability test against ${URL} (${codec.name}, ${N} msgs per client)`);
  // Warm-up round, not recorded: the first messages are slower while Node
  // compiles the code paths, which would unfairly inflate the 1-client row.
  await runRound(1);

  const rows = [];
  for (const count of CLIENT_COUNTS) {
    const row = await runRound(count);
    console.log(`  ${count} client(s): avg ${row.avgMs.toFixed(2)} ms, p95 ${row.p95Ms.toFixed(2)} ms, lost ${row.lost}`);
    rows.push(row);
  }
  console.log("\n" + save(rows));
  console.log(`Saved to ${OUT_DIR}`);
}

main().catch((err) => {
  // A refused connection has an empty message; the reason is in err.code.
  console.error(`Failed: ${err.message || err.code} (is the server running at ${URL}?)`);
  process.exit(1);
});
