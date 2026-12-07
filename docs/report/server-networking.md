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
  - A phone that loses Wi-Fi sends nothing, so its connection still looks open. A **heartbeat** pings every socket every 10 s and terminates any that missed the previous ping: a vanished phone is detected within ~20 s.
- **Failures stay local:** all sends go through `safeSend()`, which skips closed sockets and catches errors, so one bad socket can't break a loop over the others. A malformed frame gets `error {bad_format}` instead of crashing the server.
- **Reconnect:** the client logs in with `lastSeq` (its newest message); the server immediately sends every newer direct and group message (`synced: true`, oldest first), then `sync_done`.

## Metric: scalability (Person 1)

- **Method:** `server/bench/scalability.js` runs 1–4 clients **simultaneously**, each sending 200 messages (one per 10 ms) to the next client. Latency = receive − send time on **one clock** (all clients in one process), so no clock-sync error. Warm-up round not counted.
- **Setup:** laptop (i9-13900H, Windows 11, Node 24), localhost.

| Clients | Messages | Lost | Avg JSON (ms) | 95th pct JSON (ms) | Avg binary (ms) |
|---|---|---|---|---|---|
| 1 | 200 | 0 | 0.43 | 0.64 | 0.39 |
| 2 | 400 | 0 | 0.38 | 0.57 | 0.31 |
| 3 | 600 | 0 | 0.31 | 0.49 | 0.30 |
| 4 | 800 | 0 | 0.32 | 0.52 | 0.29 |

- **Result:** latency stays flat (0.3–0.4 ms) from 1 to 4 clients with nothing lost; four phones are far below one event loop's capacity. One client is slightly slower because the idle CPU wakes up more slowly. Over Wi-Fi the network adds a few ms; the server's share stays under 1 ms.

---
<!--
NOT PART OF THE REPORT. Before submitting, check:
- "The client resends unacked messages" is on Person 2's PR #2 (client retry),
  not in main yet. Keep the sentence only once that PR is merged.
- Messages are kept in RAM until Person 4's database is plugged in
  (hooks.useStore). Once it is, add: "history survives a server restart".
- Optional: re-run the metric from a second laptop over Wi-Fi
  (node bench/scalability.js ws://<server-ip>:3000) and add a note.
- Numbers from docs/measurements/scalability-json.md / -binary.md (2026-12-06).
- Where this goes in the final README is a team decision.
-->
