# Person 2: application-layer protocols, my guide

What I own, how it works step by step, how to run and test it, my metric, the demo
and likely oral-defense questions. The report text itself is `docs/report/protocols.md`.
Current state and requests to teammates: `docs/status/person2.md`.

---

## 1. What I own (and where it lives)

```
protocol/                       shared by server AND phones (one copy)
  spec.js                       THE message spec: every type, its code and fields in order
  json.js                       Protocol A: JSON text encode/decode
  binary.js                     Protocol B: length-prefixed binary frame encode/decode
  index.js                      getCodec('json' | 'binary'), detectProtocol(isBinary)
  test/protocol.test.js         10 unit tests
client/src/net/connection.js    Person 3's file. MY parts: sendReliable, resendPending,
                                ACK + retry, heartbeat
client/src/App.jsx              Person 3's file. MY 2 lines: sendMessage uses sendReliable,
                                auth_ok calls resendPending()
server/
  protocol/wire.js              encode/decode layer with PROTOCOL=auto|json|binary
                                (used by my test server; the team server uses send.js)
  p2-test-server.js             small in-memory server to demo my part on its own
  p2-test-page.html             protocol test page (not the real UI)
  test/person2.test.mjs         11 integration tests
  package.json                  my scripts: p2, p2:json, p2:binary, p2:lossy, test:p2
bench/protocol-bench.mjs        my metric: Protocol A vs B (size, latency, CPU)
docs/report/protocols.md        my report section
docs/status/person2.md          my status file
```

Needs **Node 22.13 or newer** (the team's database uses Node's built-in SQLite; the
CommonJS server can load the ES-module `protocol/` folder from 22.12).

---

## 2. Run it

From the repo folder. On Windows PowerShell, write `npm.cmd` instead of `npm` if
PowerShell says running scripts is disabled.

```bash
cd protocol && npm test              # 10 unit tests

cd server && npm install
npm run test:p2                      # 11 integration tests, about 50 s
npm run p2                           # my test server, both protocols
npm run p2:json                      # Protocol A only
npm run p2:binary                    # Protocol B only
npm run p2:lossy                     # loses 30% of messages and some ACKs: retry still delivers all

cd ..
node bench/protocol-bench.mjs 200    # my metric -> bench/results/protocol-summary.md
```

- My test server and the real server both use port 3000: stop one before starting the
  other (Ctrl + C), or set `PORT=3001`.
- Test page: `http://localhost:3000` on the laptop, `http://<laptop-IP>:3000` on phones.
  Pick a protocol, register, type a username in "send to", chat. It shows the size of
  your last message in **both** protocols.
- The real app: `cd client && npm install && npm run build`, then `cd ../server && npm start`.
  Passwords need at least 4 characters there.

---

## 3. How it works, step by step

Follow one message from Mariam's phone (Protocol B) to Omar's phone (Protocol A).

### Step 1: The spec (`protocol/spec.js`)
- One list of every message type. Each has a **code** (1 byte for Protocol B) and its
  **fields in a fixed order**, each with a kind (`int`, `str`, `bool`, `strlist`, list).
- Both protocols read this same list, so they always carry identical messages.

### Step 2: Mariam presses Send (`App.jsx` → `connection.sendReliable`)
- The app makes a `msgId` (`<username>-<time>-<counter>-<random>`) and `sentAt`.
- `sendReliable` keeps the message in a `pending` map until its `ack` arrives
  (status **sending**, ○) and returns whether it went out right now.

### Step 3: Encoding (`binary.encode` or `json.encode`)
- **Protocol A:** `JSON.stringify`. Field names are included, and quotes and newlines are
  escaped. Sent as a WebSocket **text** frame.
- **Protocol B:** `[4-byte length][version 1][type code][fields…]`. Numbers are varints,
  and each string is its byte length followed by the raw UTF-8 bytes. Sent as a
  WebSocket **binary** frame.

### Step 4: The server receives it (Person 1's `server/src/index.js`)
- For each frame: text → Protocol A, binary → Protocol B (`detectProtocol`), then
  `getCodec(...).decode`. The socket remembers its protocol (`socket.protocolName`).
- A broken frame gets `error {bad_format}`; the socket and every other phone keep working.

### Step 5: Save, forward, ACK (the server's job, same for A and B)
- The server saves the message first, which gives it a `seq`. A repeated `msgId` is not
  saved or forwarded again, only ACKed again with its original `seq`.
- It forwards with `safeSend`, which encodes **in each receiver's own protocol**: Omar
  gets JSON even though Mariam sent binary.
- It sends `{type:"ack", msgId, seq}` back. Mariam's phone removes it from `pending`
  → status **sent** (✓).

### Step 6: Delivered (`receipt` → `delivered`)
- Omar's phone sends `{type:"receipt", msgId, from:"mariam"}`.
- The server tells Mariam `{type:"delivered", msgId, by:"omar"}` → status **delivered** (✓✓).

### Step 7: When something is lost (ACK + retry, `attempt` in `connection.js`)
- Each sent message starts a 3-second timer. No ACK in time → **send again with the same msgId**.
- **Message lost:** the retry delivers it.
- **ACK lost:** the server sees the msgId again, doesn't store or forward it again, and
  only re-sends the ACK. That's how we get **no loss and no duplicates**.
- `npm run p2:lossy` shows this live (the server logs every "lost" message).

### Step 8: Connection drops (Wi-Fi off, server restart)
- Person 3's code reconnects after 1 s, 2 s, 4 s, then every 5 s, and logs in again with
  the token and `lastSeq`.
- Before login the server rejects everything (`login_first`), so nothing is resent until
  `auth_ok`. Then `resendPending()` resends every un-ACKed message, in order.
- The server sends what the phone missed (`synced: true`), then `sync_done`.
- **Heartbeat:** after login the phone sends `ping` every 5 s. No `pong` for 10 s → the
  connection is dead even if the browser hasn't noticed → drop it and reconnect. The
  timer stops on close, so there is never a second one after a reconnect.

### Step 9: Why every message arrives "on its own" (rubric: encapsulation)
- **Protocol A:** one WebSocket frame = one message, and JSON escaping keeps `"`, `\`,
  `\n` and tabs exact.
- **Protocol B:** our own length prefix means the decoder knows exactly where each
  message and each string ends. Nothing is escaped, because nothing inside a string is
  ever interpreted. Glued frames are split correctly (`decodeStream`), cut frames are rejected.

---

## 4. My metric: Protocol A vs B

Method and results are in `docs/report/protocols.md`. In short:
- Same server, machine, text and clients for both protocols; only the encoder changes.
- **Size:** exact bytes for 9 typical messages (same on every machine).
- **Latency:** 200 chat messages (100 characters) per protocol after 20 warm-up, one at a
  time, both clients in one process (one clock).
- **CPU:** average encode + decode over 50 000 runs.

Results on the cloud test machine (3 runs): B is 34% smaller for a 100-char chat and
40–78% for ack / ping / presence, 7% for a 1000-char chat. Mean latency 0.14–0.17 ms (A)
vs 0.17–0.22 ms (B). CPU 1.2–2.2 µs (A) vs 3.2–4.6 µs (B).

**To do:** run `node bench/protocol-bench.mjs 200` on my laptop and put those latency and
CPU numbers in the report (with the laptop model).

**Why:**
- B is smaller: field names, quotes and braces become positions, numbers become varints.
  The saving is largest for small messages and shrinks for long texts.
- Latency is almost the same: below 1 ms, the WebSocket and server work dominate, not
  tens of bytes. On Wi-Fi, 100 bytes take about 0.01 ms to send.
- JSON is faster on CPU: `JSON.stringify` / `JSON.parse` are built into the JavaScript
  engine in C++, while our binary code is plain JavaScript. Both take microseconds.

---

## 5. How my parts fit the team's code

- **Server (Person 1):** `server/src/index.js` decodes every frame with my codec
  (`detectProtocol` + `getCodec`), and `server/src/send.js` (`safeSend`) encodes each
  reply in the socket's own protocol. It saves once per `msgId` and ACKs repeats.
  My `wire.js` does the same plus the `PROTOCOL` switch; it's used by my test server.
- **Client (Person 3):** `createConnection({ protocol, onMessage, onStatus })` in
  `client/src/net/connection.js`.
  - `conn.sendReliable(msg)` for chat / group_msg (kept and resent until `ack`)
  - `conn.resendPending()` on every `auth_ok`
  - `conn.send(msg)` for everything else (login, receipts, group_create)
- **Vite:** `client/vite.config.js` allows only `['.', '../protocol']`, which is enough
  for the client to load `protocol/`. Never allow `'..'`: anyone on the Wi-Fi could then
  download any file in the repo, including the database.
- **Sync and database (Person 4):** the phone sends `lastSeq` in every `login`; `sync` is
  optional. Missed messages come back as `chat` / `group_msg` with `synced: true`, then
  `sync_done`.

---

## 6. Demo checklist (my rubric items)

| TA check | What to show |
|---|---|
| State the two protocols | "A = JSON text frames, B = our length-prefixed binary frames." |
| Full chat on A | `npm run p2:json` (or the real app with "A · JSON"): send, receive, Wi-Fi off and on. |
| Full chat on B | Same with `npm run p2:binary` (or "B · Binary"). |
| Explain the difference | The comparison table and the metric tables in `docs/report/protocols.md`, and the byte-by-byte example. |
| Encapsulation | Paste `مرحبا "x" {y} \| \ ` and a real line break, then "Send 1…10". Each arrives exactly once and unchanged. |
| No loss / no duplicates | `npm run p2:lossy` + "Send 1…10": all 10 arrive once, and the server log shows the "losses". |

Tip: open the browser's **dev tools → Network → WS**. Protocol A shows readable JSON text
frames, Protocol B shows "Binary Message" frames.

---

## 7. Oral defense: likely questions

- **What's an application-layer protocol here?** The rules and format of the messages our
  apps exchange (types, fields, order, encoding) on top of WebSocket and TCP.
- **Is the only difference between A and B the encoding?** Yes: same messages, same route,
  same ack/retry/heartbeat rules. Only how each message is written as bytes differs.
- **Why a length prefix if WebSocket already frames messages?** It makes our format
  self-delimiting: the decoder detects cut frames, can split glued frames, and the same
  format works on raw TCP, which has no message boundaries.
- **How does B handle quotes, `|` or newlines in the text?** It doesn't need to: the length
  comes first, so the bytes are copied, never interpreted. JSON escapes them instead.
- **What's a varint?** 7 bits per byte, the top bit means "more follows". Small numbers
  take 1 byte, a 13-digit timestamp takes 6.
- **Why value + 1?** So 0 can mean null.
- **How does the server know which protocol a phone uses?** Text frame = A, binary frame =
  B, checked on every frame. Show `detectProtocol` and `server/src/index.js`.
- **Can a JSON phone talk to a binary phone?** Yes: the server decodes to objects and
  re-encodes per receiver.
- **Message lost? ACK lost?** Show `pending` + `attempt` in `connection.js`, and the
  save-once-per-msgId check on the server.
- **Why does the retry reuse the msgId?** So the server recognises it as the same message.
- **Why resend only after login?** The server rejects everything before login, so a resend
  would be wasted; `resendPending()` runs on `auth_ok`.
- **Why a heartbeat if TCP is reliable?** A phone that loses Wi-Fi sends nothing, so its
  connection can look open for a long time. No `pong` for 10 s means it's dead.
- **Is B always better?** No: it saves bandwidth, but A is easier to debug and extend, and
  faster on CPU. On fast Wi-Fi the latency difference is invisible.
- **Why does the app let you choose?** So we can demo and measure each protocol. A real
  app would fix one.
- **Adding a field to B?** Append it at the end of its list in `spec.js` and bump `VERSION`.
- **Why is JSON faster on CPU but bigger?** Native C++ parser vs our JavaScript; names
  and quotes vs positions.

---

## 8. How my work reached `main`

- Branch `person2-protocols`, commits under my GitHub account (galalhanyy).
- Merged into `main` through pull requests (#2, #5, and the next one for the benchmark
  and docs). Check my commits at `…/commits/main?author=galalhanyy` and under
  *Insights → Contributors* (counts only `main`).
- Before each task: `git fetch --all` and read every teammate's `docs/status/*.md`.
  Update `docs/status/person2.md` in the same commit as the work.
