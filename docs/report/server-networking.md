## Network and link layer (Person 1)

- **Setup:** one laptop runs the Node.js server; all phones join the **same Wi-Fi or phone hotspot**, so every device shares one link (802.11) and one IPv4 subnet and reaches the laptop directly.
- **Binding to `0.0.0.0`:** the server listens on every network interface. `127.0.0.1` would accept only programs on the laptop itself.
- **Address:** at start-up the server prints the laptop's LAN IPv4 addresses (e.g. `http://192.168.1.110:3000`); phones open that address, never `localhost` (which on a phone means the phone).
- **Issues:** Windows Firewall must allow Node.js on *Private* networks; university Wi-Fi isolates devices, so we use a phone hotspot.

## Transport layer: WebSocket over TCP (Person 1)

- **TCP:** connection-oriented, reliable and ordered; within a connection, data is never lost, duplicated or reordered. UDP would force us to rebuild all of that.
- **WebSocket:** browsers can't open raw TCP/UDP sockets. A WebSocket starts as an HTTP request with `Upgrade: websocket`, then becomes a **full-duplex** channel on the same TCP connection, so the server **pushes** each message instantly: no polling, no refresh.
- **One port (3000)** serves the React app, `/stats` and the WebSocket, so a phone needs one address.
- **Both protocols:** a text frame is Protocol A (JSON), a binary frame Protocol B. The server detects it per frame and answers in the same protocol, so A and B phones can talk.
- **TCP is not enough:** if Wi-Fi drops, data in flight on the dead connection is lost. So each message carries a client-made `msgId`; the server saves it **once per `msgId`** before replying `ack {msgId, seq}`. The client resends unacked messages; a resend is acked again with the original `seq` but **never stored or forwarded twice**.

## Server: connections, online users, disconnects (Person 1)

- **Many clients:** one event loop handles every socket; each message is short work, so no client blocks another.
- **Online users:** a map `username → set of sockets` (a set allows two devices per user), filled at `login`. A message's sender is taken from the socket's login, never from the message, so nobody can impersonate someone else. Everyone gets `presence` updates.
- **Disconnects:**
  - Clean close or TCP reset → the `close` event removes **only that socket**.
  - A phone that loses Wi-Fi sends nothing, so its connection still looks open. A **heartbeat** pings every socket every 5 s and terminates any that missed the previous ping: a vanished phone is detected within 5–10 s.
- **Failures stay local:** all sends go through `safeSend()`, which skips closed sockets and catches errors, so one bad socket can't break a loop over the others. A malformed frame gets `error {bad_format}` instead of crashing the server.
- **Reconnect:** the client logs in with `lastSeq` (its newest message); the server immediately sends every newer direct and group message (`synced: true`, oldest first), then `sync_done`.

## Metric: scalability (Person 1)

- **Method:** `server/bench/scalability.js` runs 1–4 clients **simultaneously**, each sending 200 messages (one per 10 ms) to the next client. Latency = receive − send time on **one clock** (all clients in one process), so no clock-sync error. Warm-up round not counted.
- **Setup:** laptop (i9-13900H, Windows 11, Node 24), localhost, the full server with the SQLite database on (each message written to disk before it is acked).

| Clients | Messages | Lost | Avg JSON (ms) | 95th pct JSON (ms) | Avg binary (ms) |
|---|---|---|---|---|---|
| 1 | 200 | 0 | 2.20 | 2.49 | 1.35 |
| 2 | 400 | 0 | 2.00 | 2.86 | 1.89 |
| 3 | 600 | 0 | 2.01 | 3.36 | 2.24 |
| 4 | 800 | 0 | 2.81 | 4.92 | 2.65 |

- **Result:** nothing lost at any load. Latency rises only slightly, from about 2 ms to 2.7 ms, at 4 clients (400 messages/s in total). The cost is the disk write per message, not the networking: with the database off, the same test gave a flat 0.3–0.4 ms. More clients means more writes queued on one disk, which is why the 95th percentile grows faster than the average. Four phones stay far below the server's limit.

---
<!--
NOT PART OF THE REPORT. Before submitting, check:
- Client retry (Person 2, PR #2) and the database (Person 4) are both merged,
  so the "resends unacked messages" and sync sentences are true.
- Optional: re-run the metric from a second laptop over Wi-Fi
  (cd server; node bench/scalability.js ws://<real server IP>:3000) and add a note.
- Numbers from docs/measurements/scalability-json.md / -binary.md
  (2026-12-07, database ON). The 0.3-0.4 ms comparison is the 2026-12-06 run
  with messages in RAM only.
- Where this goes in the final README is a team decision.
-->
