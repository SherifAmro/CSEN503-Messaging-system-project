# Person 2 status: application-layer protocols

Branch: `person2-protocols`. Everything under Done is in `main` (PRs #2 and #5), except the `p2` scripts, which are on my branch until my next PR. When merging Person 4's PR #4, one `server/package.json` conflict was resolved: their scripts kept as they are, plus my `test:p2`.

## Done
- `protocol/spec.js`: the shared message spec. 17 types, each with a 1-byte code and its fields in a fixed order. `VERSION = 1`
- `protocol/json.js`: Protocol A. One JSON object per WebSocket **text** frame. Rejects missing or unknown `type`, ignores unknown fields
- `protocol/binary.js`: Protocol B. `[4-byte length][version][type code][fields]` per WebSocket **binary** frame. Varints for numbers, length-prefixed UTF-8 strings (nothing escaped). Rejects cut frames, a wrong version, leftover bytes and invalid UTF-8. `decodeStream` splits frames that arrive glued together
- `protocol/index.js`: `getCodec('json' | 'binary')` and `detectProtocol(isBinaryFrame)`
- `protocol/test/protocol.test.js`: 10 unit tests (every type, special characters, Arabic/emoji, glued and cut frames, binary smaller than JSON)
- `server/protocol/wire.js`: server encode/decode layer with a `PROTOCOL=auto|json|binary` switch
- **Client "no message loss"** (agreed with Person 3), added to Person 3's `client/src/net/connection.js`:
  - `sendReliable(msg)` keeps each chat / group_msg until its `ack`, and resends it every 3 s with the same `msgId`. It returns whether the message went out right now (the Benchmark counts `false` as lost)
  - Nothing is resent before login (the server answers `login_first`). `resendPending()` resends everything un-ACKed, in order, after each `auth_ok`
  - `App.jsx`: `sendMessage()` uses `sendReliable`, and `auth_ok` calls `resendPending()`. That replaces my `TODO (Person 2)`
- **Client heartbeat:** after login, `ping` every 5 s. No `pong` for 10 s → drop the socket and reconnect. The timer stops on close, so there are never two after a reconnect
- My own planned `connection.js` is dropped. Person 3's file is the only client connection
- `server/p2-test-server.js` + `server/p2-test-page.html`: a small in-memory server to demo my part on its own.
  - Env: `PROTOCOL=auto|json|binary`, and `DROP_RATE=0.3` to "lose" 30% of messages and some acks
  - The page uses Person 3's real `connection.js`: register / log in, pick Protocol A or B, send, "Send 1…10", sent / delivered status, the message's size in both protocols, protocol switch (reconnects with the token)
- **How I checked (2026-12-06):**
  - Unit tests: 10/10 pass
  - `wire.js`: received a `ping` in each protocol and replied in the same protocol
  - The example chat message round-trips exactly: 121 B in JSON, 32 B in binary
  - 16 scripted checks of the client connection (Node, real WebSockets):
    - **Against Sherif's real server on `main`**, one phone on Protocol B and one on Protocol A:
      - delivered once, text unchanged (quotes, Arabic, emoji)
      - a resent `msgId` is ACKed with the same `seq` and not delivered twice
      - pings answered with `pong`
      - server killed and restarted: 2 messages typed while it was down were sent after re-login, arrived once, in order
    - **Against a fake server:**
      - first `ack` dropped → resent after 3.0 s with the same `msgId`
      - pongs stopped → reconnected after 13 s, and only one ping timer afterwards
  - Test page in a real headless browser (Chromium), alice on JSON + bob on binary, with no loss and with `DROP_RATE=0.3`:
    - special text unchanged (Arabic, quotes, braces, `|`, `\`, tab, newline, emoji)
    - "Send 1…10" arrived exactly once each, even with 12 simulated losses
    - all 11 messages show "delivered"
    - protocol switch keeps working
    - no console errors
  - **Person 3's React app with my retry, on `main` after PR #2** (built with esbuild in a scratch copy, real server, phone-sized headless Chromium), alice on Protocol A + bob on B:
    - chat both ways, text unchanged, ✓✓ delivered
    - burst of 5 shown once each
    - message typed while the server was down showed ○, then was resent after the app reconnected, shown once, ✓✓
    - no app errors in the console
- `bench/protocol-bench.mjs`: my metric, Protocol A vs B. Run from the repo root: `node bench/protocol-bench.mjs 200` (needs `cd server && npm install` first). Tables go to `bench/results/protocol-summary.md` (not committed)
  - Size, exact for 9 typical messages: B saves 34% on a 100-char chat, 40–78% on ack / ping / presence, 7% on a 1000-char chat
  - Latency, 200 chats per protocol after 20 warm-up, one at a time, one clock: mean 0.14–0.17 ms (A) vs 0.17–0.22 ms (B) on 3 runs (cloud test machine, Xeon 2.1 GHz, Linux, Node 22). My laptop's numbers will replace these in the report
  - CPU, encode + decode of one 100-char chat: 1.2–2.2 µs (A) vs 3.2–4.6 µs (B)
- `p2` scripts in `server/package.json`, after Person 4's: `npm run p2` (both protocols), `p2:json` (A only), `p2:binary` (B only), `p2:lossy` (`DROP_RATE=0.3`). Each starts in the right mode (checked 2026-12-07)
- `server/test/person2.test.mjs` + `npm run test:p2`: 11 integration tests using Person 3's real `connection.js` against `p2-test-server.js` (plus a small fake server inside the test for lost ACKs, restarts and dead connections). Works on Windows (no Linux-only signals). About 48 s:
  - each protocol: special characters + burst of 10 arrive unchanged, once each, in order
  - JSON phone ↔ binary phone
  - each protocol: 30% of messages and some ACKs lost → no gaps, no repeats
  - offline receiver gets 3 missed messages exactly once (`synced: true`, `sync_done`)
  - `PROTOCOL=json`: a binary frame gets `error`, and the same socket still works
  - login for an unknown user with no password → `auth_error`, and the server keeps running
  - lost ACK → resent after 3 s with the same `msgId`
  - server restart → messages typed while it was down are sent after login, in order
  - heartbeat: no pong for 10 s → reconnect, one ping timer afterwards
  - 10/10 on 3 runs in a row, then 11/11 after the fix below (2026-12-07)
- `docs/report/protocols.md`: my report section, in the team's `docs/report/` format: shared message model, Protocol A, Protocol B (with the 32-byte example), how they're chosen and compared, client reliability, and the metric with results. Every number and behaviour checked against the code and the benchmark output (2026-12-07). ~1200 words with 4 tables
- `docs/person2-guide.md`: my study guide (files, how it works step by step, how to run, demo checklist, oral-defense answers), updated to what's actually in the repo
- Fixed (reported by a teammate): `p2-test-server.js` crashed on `login` for an unknown username with no password (`undefined === undefined` let it "log in", then `users.get(...).token` threw). It now checks the user exists and the password is a string. The new test fails on the old code and passes on the fixed one. The real server is not affected

## In progress
- Run `node bench/protocol-bench.mjs 200` on my laptop and replace the latency and CPU numbers in `docs/report/protocols.md` (they're from a cloud test machine; sizes are exact everywhere)
- PR into `main` for the benchmark, report and guide

## Not started
- Nothing else from my part of the split

## Needs from others
- **Everyone:** my report section is ~1200 words (Person 1's ~650). If the report runs over 3 pages, the notes at the bottom of `docs/report/protocols.md` say what to cut first
- **Person 3 (Marwan):** nothing. Retry + heartbeat are done as agreed and now in `main`, and tested in your React app. Have a look at the 2-line `App.jsx` change if you like
- **Person 1 (Sherif):**
  - Nothing to test for me: I tested the React app with my retry on `main` (see Done). A try on real phones is still welcome
  - Decide: keep your `server/src/send.js`, so the `PROTOCOL=json|binary` switch exists only in my test server, or call `wire.receive(ws, data, isBinary)` / `wire.send(ws, msg)` from `index.js` and `send.js`
- **Person 4 (mhany17):** nothing. Your `package.json` is merged, and my scripts go after yours. FYI: `test:p4` points to `test/person4.test.js`, which isn't in `main` yet

## Others can use
- `import { getCodec, detectProtocol, MESSAGE_TYPES, VERSION, PROTOCOLS } from 'protocol/index.js'`
  - `getCodec('json' | 'binary')` → `{ name, binary, encode(msg), decode(data), size(encoded) }`
    - `encode` returns a string (json) or a `Uint8Array` (binary)
    - `decode` accepts a string, `Buffer`, `ArrayBuffer` or `Uint8Array`
    - `size` returns the byte count
  - `detectProtocol(isBinaryFrame)` → `'binary'` or `'json'`
  - `MESSAGE_TYPES[type]` → `{ code, fields: [[name, kind], ...] }`
- `binary.decodeStream(bytes)` → `{ messages: [...], rest }`, for frames glued together or half-received
- Server (CommonJS): `const wire = require('./protocol/wire')`
  - `wire.receive(ws, data, isBinary)` → `{ msg, bytes, protocol }`. Throws on a bad frame: reply with `error` and keep the socket open
  - `wire.send(ws, obj)` → number of bytes sent, encoded in that socket's protocol
  - `wire.MODE` → `'auto' | 'json' | 'binary'`
- Client (`createConnection(...)` in `client/src/net/connection.js`):
  - `conn.sendReliable(msg)` → `true` if it went out now. `msg.msgId` is required. It is kept and resent every 3 s until its `ack`
  - `conn.resendPending()` → number resent. Call once after every `auth_ok` (it also starts the heartbeat)
  - `conn.pendingCount()` → messages still waiting for an `ack`
  - `conn.send(msg)` → `true` if it went out now, no retry (login, receipts, group_create)
- Message rules (from `spec.js`):
  - Client sends `chat` / `group_msg` with `seq: null, from: null, synced: false`
  - Server replies `ack { msgId, seq }` after saving
  - Receiver sends `receipt { msgId, from }`, and the server tells the sender `delivered { msgId, by }`
  - Offline sync: the spec's main way is `login { ..., lastSeq }` on every login (`0` = send everything). `sync { lastSeq }` is optional, for asking again later. Server replies with `chat` / `group_msg` with `synced: true`, oldest first, then `sync_done { count }`
  - Adding a field: append it at the end of its list in `spec.js` and bump `VERSION`

## How to run/test
```bash
cd protocol && npm test          # 10 unit tests (Node 22.13+ for the whole project)
cd server && npm install && npm start      # real server; then the client as in Person 3's status

# my demo server (stop the real server first: both use port 3000). Open http://localhost:3000 or http://<laptop-ip>:3000
cd server && npm run p2           # both protocols
cd server && npm run p2:json      # Protocol A only
cd server && npm run p2:binary    # Protocol B only
cd server && npm run p2:lossy     # loses 30% of messages and some ACKs: retry still delivers all
# Windows PowerShell: use npm.cmd instead of npm if scripts are blocked
```
```bash
cd server && npm install && npm run test:p2   # 11 integration tests, about 48 s
```

## Last updated
2026-12-07
