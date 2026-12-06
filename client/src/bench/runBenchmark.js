// =====================================================================
// runBenchmark.js (Person 3): my metric, group chat vs one-to-one latency.
//
// WHAT IS MEASURED
//   For each test message: the time from pressing "send" on THIS phone
//   until the 'delivered' receipt comes back from every recipient.
//     one-to-one: until the 1 recipient's receipt arrives
//     group:      until the LAST member's receipt arrives
//   We also record the time until the server's 'ack' (server round trip).
//
// WHY ON THE SENDER'S CLOCK ONLY
//   Phone clocks are never exactly in sync; a few ms of difference between
//   two phones is as big as the thing we measure. So we never subtract one
//   phone's time from another's. Start and end are both taken here, with
//   performance.now() (a precise clock that never jumps).
//   The result is a round trip: sender -> server -> recipient -> server -> sender.
//
// METHOD
//   - Messages go through the normal send path (same encode, same socket),
//     so we measure the real system.
//   - One message at a time: the next is sent only when the previous one
//     is fully delivered (or timed out), so messages don't queue behind
//     each other.
//   - One-to-one and group messages ALTERNATE (dm 1, group 1, dm 2, ...),
//     so a Wi-Fi slowdown during the run affects both equally.
//   - No 'delivered' within the timeout = counted as lost, not as a time.
// =====================================================================

/**
 * @param {object} o
 * @param {Array<{kind, label, convKey, members, needed}>} o.targets  what to compare
 * @param {number} o.count       messages per target
 * @param {(convKey, text) => {msgId, sent}} o.send   the app's normal send function
 * @param {(listener) => () => void} o.subscribe      get every 'ack'/'delivered'; returns unsubscribe
 * @param {(result) => void} o.onResult   called after each message (for progress)
 * @param {() => boolean} o.shouldStop    true = stop early
 */
export async function runBenchmark({
  targets, count, send, subscribe, onResult, shouldStop,
  timeoutMs = 5000, gapMs = 100,
}) {
  const pending = new Map(); // msgId -> measurement in progress

  const unsubscribe = subscribe((msg) => {
    const p = pending.get(msg.msgId);
    if (!p) return; // not one of our test messages
    const elapsed = performance.now() - p.startedAt;
    if (msg.type === 'ack' && p.ackMs === null) p.ackMs = elapsed;
    if (msg.type === 'delivered') {
      p.deliveredBy.add(msg.by); // a Set, so a duplicate receipt counts once
      if (p.deliveredBy.size >= p.needed) p.finish(elapsed);
    }
  });

  const results = [];
  try {
    for (let i = 1; i <= count; i++) {
      for (const target of targets) {
        if (shouldStop()) return results;
        const result = await measureOne(target, i);
        results.push(result);
        onResult(result);
        await sleep(gapMs);
      }
    }
    return results;
  } finally {
    unsubscribe();
  }

  function measureOne(target, i) {
    return new Promise((resolve) => {
      const startedAt = performance.now();
      const { msgId, sent } = send(target.convKey, `⏱ bench ${target.kind} ${i}/${count}`);
      const base = { kind: target.kind, label: target.label, members: target.members, i, msgId };

      if (!sent) {
        resolve({ ...base, ackMs: null, deliveredMs: null, receipts: 0, lost: true });
        return;
      }

      // Safe to register after send(): replies arrive as separate events,
      // which JavaScript can only run after this function has finished.
      const p = { startedAt, ackMs: null, deliveredBy: new Set(), needed: target.needed };
      const timer = setTimeout(() => finish(null), timeoutMs);
      p.finish = finish;
      pending.set(msgId, p);

      function finish(deliveredMs) {
        clearTimeout(timer);
        pending.delete(msgId);
        resolve({
          ...base,
          ackMs: p.ackMs,
          deliveredMs,
          receipts: p.deliveredBy.size,
          lost: deliveredMs === null,
        });
      }
    });
  }
}

/** avg / median / p95 / min / max of the delivered times for one kind. */
export function summarize(results, kind) {
  const rows = results.filter((r) => r.kind === kind);
  const times = rows.filter((r) => !r.lost).map((r) => r.deliveredMs).sort((a, b) => a - b);
  const acks = rows.map((r) => r.ackMs).filter((v) => v !== null);
  return {
    sent: rows.length,
    lost: rows.length - times.length,
    avg: average(times),
    median: percentile(times, 50),
    p95: percentile(times, 95),
    min: times.length ? times[0] : null,
    max: times.length ? times[times.length - 1] : null,
    avgAck: average(acks),
  };
}

/** One CSV row per test message, for the report's table/graph. */
export function toCsv(results, { protocol, startedAt }) {
  const header = 'run_started,protocol,kind,target,members,i,msg_id,ack_ms,delivered_ms,receipts,lost';
  const lines = results.map((r) =>
    [
      startedAt, protocol, r.kind, r.label, r.members, r.i, r.msgId,
      fmt(r.ackMs), fmt(r.deliveredMs), r.receipts, r.lost,
    ].map(csvCell).join(','),
  );
  return [header, ...lines].join('\n') + '\n';
}

// ---------------- helpers ----------------

function average(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** Nearest-rank percentile of an already sorted list. */
function percentile(sorted, p) {
  if (!sorted.length) return null;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(rank, sorted.length) - 1];
}

function fmt(ms) {
  return ms === null ? '' : ms.toFixed(2);
}

function csvCell(value) {
  let s = String(value);
  // Group names, usernames and msgIds come from other users. A value like
  // "=HYPERLINK(...)" would run as a formula when the CSV is opened in
  // Excel/Sheets, so prefix risky first characters with ' to keep it text.
  // (Our numbers never start with these characters, so they're unaffected.)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
