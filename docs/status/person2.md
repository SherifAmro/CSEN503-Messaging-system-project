# Person 2 status: application-layer protocols

Branch: `person2-protocols`. The first 3 commits (spec, Protocol A, Protocol B) are already in `main`. The unit tests and `wire.js` are on my branch only, waiting for a PR.

## Done
- `protocol/spec.js`: the shared message spec. 17 types, each with a 1-byte code and its fields in a fixed order. `VERSION = 1`
- `protocol/json.js`: Protocol A. One JSON object per WebSocket **text** frame. Rejects missing or unknown `type`, ignores unknown fields
- `protocol/binary.js`: Protocol B. `[4-byte length][version][type code][fields]` per WebSocket **binary** frame. Varints for numbers, length-prefixed UTF-8 strings (nothing escaped). Rejects cut frames, a wrong version, leftover bytes and invalid UTF-8. `decodeStream` splits frames that arrive glued together
- `protocol/index.js`: `getCodec('json' | 'binary')` and `detectProtocol(isBinaryFrame)`
- `protocol/test/protocol.test.js`: 10 unit tests (every type, special characters, Arabic/emoji, glued and cut frames, binary smaller than JSON)
- `server/protocol/wire.js`: server encode/decode layer with a `PROTOCOL=auto|json|binary` switch
- **How I checked:**
  - Unit tests: 10/10 pass on this branch (2026-12-06)
  - `wire.js`: received a `ping` in each protocol and replied in the same protocol
  - The example chat message round-trips exactly: 121 B in JSON, 32 B in binary
  - Sherif's server on `main` (`send.js`, `index.js`) loads `protocol/` with `require` on Node 22.12+
  - Person 3 tested the real server with both protocols, including Arabic and cross-protocol group chat

## In progress
- Agreeing with Person 3 who adds client ACK + retry (see "Needs from others"), then doing it
- Opening a PR for the 2 commits not yet in `main` (unit tests, `wire.js`)

## Not started
- Client "no loss": resend the same `msgId` when no `ack` arrives within 3 s. My planned `client/src/net/connection.js` (outbox, retry, heartbeat) is **not** committed because Person 3 already has a different file at the same path
- `server/p2-test-server.js` + `server/p2-test-page.html` + `p2` scripts in `server/package.json` (standalone demo: `p2:json`, `p2:binary`, `p2:lossy`)
- `server/test/person2.test.mjs`: 8 integration tests (lossy network + retry, cross-protocol chat, reconnect)
- `bench/protocol-bench.mjs`: my metric, Protocol A vs B (size, latency, CPU), run on my laptop
- `docs/protocol-spec.md`: report section. Fix the binary example to **32 bytes**, use my own benchmark numbers, and say `msgId` is any unique string (Person 3's client uses `<username>-<ms>-<counter>-<random>`, not 32 hex)

## Needs from others
- **Person 3 (Marwan):** choose one for your `TODO (Person 2)` in `client/src/App.jsx` → `sendMessage()`:
  1. I fill that TODO: keep each un-ACKed `wire` object, resend it after 3 s with the same `msgId`, and resend all of them after every reconnect + login. Your `connection.js` stays.
  2. I add the retry outbox inside your `client/src/net/connection.js` (new `sendReliable(msg)`), and you call it from `sendMessage()`.
  - Either way, I won't replace your `connection.js` with mine.
- **Person 1 (Sherif):**
  - Please merge my branch through my PR on GitHub, not by merging it directly.
  - Decide: keep your `server/src/send.js`, so the `PROTOCOL=json|binary` switch exists only in my test server, or call `wire.receive(ws, data, isBinary)` / `wire.send(ws, msg)` from `index.js` and `send.js`.
- **Person 4 (mhany17):**
  - The server needs a duplicate check: a repeated `msgId` must be ACKed again but not stored or forwarded again. Without it, my client retry would show duplicates.
  - You also edit `server/package.json`. I'll add only my `p2*` scripts after yours are merged.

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
- Message rules (from `spec.js`):
  - Client sends `chat` / `group_msg` with `seq: null, from: null, synced: false`
  - Server replies `ack { msgId, seq }` after saving
  - Receiver sends `receipt { msgId, from }`, and the server tells the sender `delivered { msgId, by }`
  - Offline sync: the spec's main way is `login { ..., lastSeq }` on every login (`0` = send everything). `sync { lastSeq }` is optional, for asking again later. Server replies with `chat` / `group_msg` with `synced: true`, oldest first, then `sync_done { count }`. All of these round-trip in both protocols, so no spec change is needed
  - Adding a field: append it at the end of its list in `spec.js` and bump `VERSION`

## How to run/test
```bash
cd protocol && npm test          # 10 unit tests (needs Node 22.12+)
cd server && node -e "require('./protocol/wire.js')"   # checks the server can load the ES-module protocol package
```
(The demo server, integration tests and benchmark commands are added with those commits.)

## Last updated
2026-12-06
