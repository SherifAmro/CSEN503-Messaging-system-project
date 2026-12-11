## Application-layer protocols: shared message model (Person 2)

- **One spec, two encodings:** every message is an object with a `type` and fixed fields, listed once in `protocol/spec.js` for server and phones. A and B carry **exactly the same messages**; only the bytes differ, so a JSON phone and a binary phone can chat (the server re-encodes for each receiver).
- **Transport:** WebSocket over TCP, port 3000. One message = one WebSocket frame.
- **IDs:** `msgId`: unique string made by the sender's phone, reused on every retry. `seq`: given by the server when it saves the message, always increasing.

| Type | Direction | Fields | Meaning |
|---|---|---|---|
| `register` / `login` | C→S | username, password (login: **or** token), lastSeq | Log in; `lastSeq` = newest message I have |
| `chat` | both | seq, msgId, from, to, text, sentAt, synced | One-to-one message (C→S: seq/from empty, the server fills them in) |
| `group_msg` | both | seq, msgId, from, groupId, text, sentAt, synced | Group message |
| `group_create` / `group_created` | C→S / S→C | name, members[] (+ groupId) | Create a group / group info for every member |
| `sync` / `sync_done` | C→S / S→C | lastSeq / count | Ask again for missed messages / end of the missed batch |
| `receipt` / `delivered` | C→S / S→C | msgId, from / msgId, by | "I received it" → status **delivered** (✓✓) |
| `ack` | S→C | msgId, seq | "Saved" → status **sent** (✓) |
| `ping` / `pong` | C→S / S→C | t | Heartbeat |
| `auth_ok` / `auth_error` / `presence` / `error` | S→C | token, groups / reason / users[{username, online}] / reason | Logged in / refused / who is online / bad request (socket stays open) |

## Protocol A: JSON text (Person 2)

- **Format:** one JSON object per WebSocket **text** frame, UTF-8, every field named:
  `{"type":"chat","seq":null,"msgId":"7f3a","from":null,"to":"omar","text":"hi \"x\"","sentAt":1764612345678,"synced":false}` (121 bytes).
- **Rules:** `type` must be in the spec, or the message is rejected; unknown extra fields are ignored. `JSON.stringify` escapes `"`, `\` and newlines, and `JSON.parse` reverses it exactly; Arabic and emoji pass as UTF-8.

## Protocol B: custom length-prefixed binary frame (Person 2)

- **Format:** one frame per WebSocket **binary** frame: `[length: 4 B, big-endian][version: 1 B][type code: 1 B][fields in spec order]` (length = bytes after it; version 1; chat = 3, ack = 22). Fields have no names: position says which is which.
  - **int:** varint of (value + 1), so 0 = null. A varint uses 7 bits per byte; the top bit means "more bytes follow". 5 → 1 byte; a millisecond timestamp → 6 bytes instead of 13 characters.
  - **str:** varint of (byte length + 1), then the raw UTF-8 bytes (0 = null). **bool:** 1 byte. **list:** varint count, then each item.
- **Example:** the same chat message, **32 bytes** instead of 121:
  `00 00 00 1c` length 28 · `01` version · `03` chat · `00` seq null · `05 37 66 33 61` msgId "7f3a" · `00` from null · `05 6f 6d 61 72` to "omar" · `07 68 69 20 22 78 22` text `hi "x"` · `cf 9e de d8 ad 33` sentAt · `00` synced false.
- **Special characters:** each string carries its byte length, so the decoder copies the bytes without looking inside: quotes, `|`, `\`, newlines, Arabic and emoji need **no escaping**.
- **Safety:** cut frames, wrong version, unknown type, leftover bytes and invalid UTF-8 are rejected, never misread. The length prefix makes frames self-delimiting (`decodeStream` splits glued frames), so it would also work on raw TCP. A new field may only be appended, with a version bump.

## Choosing and comparing the protocols (Person 2)

- **Selection:** the phone picks A or B at login. The server checks **each frame** (text = A, binary = B) and answers in the same protocol. Our test server can be limited to one (`npm run p2:json` / `p2:binary`); other frames get `error` and the socket stays open.

| | Protocol A: JSON | Protocol B: binary |
|---|---|---|
| Field identification | By **name** in every message | By **position** (schema in `spec.js`) |
| Readable by people | Yes (browser dev tools) | No, needs the decoder |
| Size | Larger | 34% smaller for a 100-char chat, 40–78% for ack / ping / presence |
| Special characters | Escaped (`\"`, `\n`) | Length-prefixed, nothing escaped |
| Message boundaries | WebSocket frame only | Own length prefix (works on raw TCP too) |
| Adding a field | Easy, old phones ignore it | Append it and bump the version |
| Encode + decode CPU | Faster (native JSON in V8) | Slower (our JavaScript) |
| Error detection | Invalid JSON / unknown type | Length, version, type, leftover bytes, valid UTF-8 |

- **B wins** with many small messages, slow or metered mobile data, raw TCP; **A wins** for debugging, frequent changes and CPU.

## Client reliability (Person 2, same for A and B)

- **Retry:** the phone keeps each chat / group message until its `ack` and resends it every 3 s with the **same `msgId`**; the server stores a `msgId` once (see Person 1), and the receiver ignores a `msgId` it already shows. A lost message or lost ACK still ends in exactly one delivery.
- **Reconnect:** after 1 s, 2 s, 4 s, then every 5 s; it logs in with token + `lastSeq` and, on `auth_ok`, resends its un-ACKed messages in order (the server rejects everything before login).
- **Heartbeat:** after login, `ping` every 5 s; no `pong` for 10 s → drop and reconnect, since a phone that lost Wi-Fi can look connected.

## Metric: Protocol A vs B (Person 2)

- **Method** (`bench/protocol-bench.mjs`): same server, machine, text and clients; only the encoder changes. **Size:** exact bytes of typical messages. **Latency:** 200 chats (100 characters) per protocol after 20 warm-up, one at a time, both clients in one process (one clock). **CPU:** mean encode + decode over 50 000 runs.

| Message | A: JSON (B) | B: binary (B) | B saves |
|---|---|---|---|
| chat, "ok" | 147 | 63 | 57% |
| chat, 100-char | 244 | 160 | 34% |
| chat, Arabic | 223 | 139 | 38% |
| chat, 1000-char | 1135 | 1052 | 7% |
| ack | 68 | 41 | 40% |
| ping | 33 | 12 | 64% |
| presence, 4 users | 172 | 37 | 78% |

Laptop: Intel Core i5-10210U (1.6 GHz), Windows, Node 26; server and both clients on the laptop.

| | A: JSON | B: binary |
|---|---|---|
| Latency, mean (median / p95) | 0.34 ms (0.33 / 0.48) | 0.33 ms (0.29 / 0.57) |
| Encode + decode CPU, 100-char chat | 2.0 µs | 4.5 µs |

- **Result:** B is smaller because names, quotes and braces become positions and numbers become varints; the saving is largest for small control messages and shrinks for long texts. Latency is nearly equal and far below 1 ms: WebSocket and server work dominate (on Wi-Fi, 100 bytes take ~0.01 ms). JSON is faster on CPU (built into the engine; ours is plain JavaScript), but both take microseconds. **B saves bandwidth; A is simpler to debug and extend.**

---
<!--
NOT PART OF THE REPORT. Before submitting, check:
- Latency and CPU numbers are from my laptop (one run of `node bench/protocol-bench.mjs 200`, 2026-12-08).
  On a cloud test machine (3 runs) they were 0.14–0.17 vs 0.17–0.22 ms and 1.2–2.2 vs 3.2–4.6 µs:
  same conclusion. Size numbers are exact and the same on every machine.
- Optional: one latency run with real phones over Wi-Fi, to show the network dominates both.
- Length: ~1200 words with 4 tables (Person 1's section is ~650). If the report runs over 3 pages,
  cut first: the message-type table (keep a one-line list) and the A/B comparison table (the metric tables show the same).
- Server-side detail (save once per msgId, server heartbeat every 5 s) is in Person 1's section, so this one only covers the phone side.
-->
