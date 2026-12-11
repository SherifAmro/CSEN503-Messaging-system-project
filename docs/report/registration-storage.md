## Additional feature 2: Registration and persistent storage (Person 4)

- **What it does:** users register with a username and password and log in from any device. Every message and group is saved in a database on the server, so a user sees their full history on a new device, gets messages sent while they were offline as soon as they reconnect, and nothing accepted is lost when the server restarts.
- **Storage:** SQLite (Node's built-in `node:sqlite`), one file `server/data/chat.db`, 5 tables: `users`, `sessions`, `groups`, `group_members`, `messages`. WAL mode with `synchronous = FULL`: every write is on disk before the server continues.
- **Accounts:**
  - `register`: a random 16-byte salt per user; only `scrypt(password, salt)` and the salt are stored, never the password.
  - `login`: the typed password is hashed with the stored salt and compared in constant time (`timingSafeEqual`). Unknown user and wrong password give the same error, so usernames can't be probed.
  - A random token is returned in `auth_ok`; the phone uses it to log back in by itself after a reconnect.
- **How a message is stored and synced:**
  1. The server saves the message **before** it sends the `ack`, so an `ack` means "safely on disk". If saving fails there is no `ack` and the phone retries.
  2. SQLite gives each message the next server-wide number, `seq`.
  3. `msg_id` is `UNIQUE` and inserted with `INSERT OR IGNORE`: a retried message is acked again with its original `seq` but not stored or delivered twice.
  4. On login the phone sends `lastSeq`, the highest `seq` it has. One query returns every newer message the user sent, received or got through a group, oldest first, marked `synced: true`. A new device sends 0 and gets the whole history.
- **Design decisions:**
  - **The database is the single source of truth**, with one number (`seq`) per message. One query handles both offline sync and history on a new device; phone clocks are never used for ordering.
  - **One copy per group message** with its `groupId`; members find it through `group_members`, so a group of any size costs one row.
  - The store plugs into the server through one call, `hooks.useStore(store)`; routing code never touches SQL.
- **Known limits:**
  - Login tokens never expire, and there is no "log out other devices".
  - No HTTPS: passwords travel unencrypted over the Wi-Fi (they are only hashed on the server).
  - One SQLite file on one laptop: it can't be shared by several servers.
  - A page reload starts at `lastSeq = 0`, so the whole history is downloaded again.
- **Code:** `server/db/schema.sql`, `server/db/store.js` (`saveMessage`, `getMessagesSince`), `server/auth/auth.js` (`register`, `login`), `server/src/session.js` (`handleLogin`), `server/src/groups.js` (groups in SQLite).

## Server metrics display (Person 4)

- `http://<laptop-IP>:3000/metrics` shows active connections, online users, messages and bytes in/out per second and in total, and a 60-second chart.
- The numbers come from the server's counters (`server/src/stats.js`). `server/metrics/metrics.js` pushes a snapshot every second with **Server-Sent Events** (`/metrics/stream`), so the page updates live without reloading.

## Metric: persistence on vs off (Person 4)

- **Question:** how much latency does saving every message to disk add?
- **Method:** the same server run twice, with the database on disk (`PERSIST=on`) and in memory only (`PERSIST=off`); nothing else changes. 1 sender and 1 receiver, Protocol A (JSON), 100-character messages, 200 messages per mode sent one at a time, after 20 warm-up messages that are not counted. Both clients run in one process on the same machine as the server, so both times come from one clock. Measured: **ack** (send → sender gets the `ack`) and **delivery** (send → receiver gets the message). Script: `node bench/persistence.js 200` (in `server/`).
- **Setup:** a 4-core Linux test machine (Intel Xeon 2.3 GHz, Node 22.23); server and both clients on the same machine, so no network delay is included.

| ms | Disk: ack | Disk: delivery | Memory: ack | Memory: delivery |
|---|---|---|---|---|
| Average | 0.31 | 0.34 | 0.12 | 0.15 |
| Median | 0.30 | 0.31 | 0.11 | 0.13 |
| 95th percentile | 0.57 | 0.66 | 0.18 | 0.21 |
| Slowest | 1.30 | 1.81 | 0.70 | 0.76 |

- **Result:** saving to disk adds about **0.19 ms** per message (0.34 ms vs 0.15 ms average delivery, 0.31 vs 0.12 ms ack). Every message still arrived within 2 ms. The difference is the cost of one disk commit per message, which the server waits for before it acks. It is what makes "no message lost on restart" possible, and it is small next to the Wi-Fi delay between two phones (several ms), so users don't notice it. Memory only is faster but loses every message when the server stops.

---
<!--
NOT PART OF THE REPORT. Before submitting, check:
- The numbers are from a cloud test machine (2026-12-08, 200 messages per mode).
  Better: run `node bench/persistence.js 200` in server/ on the demo laptop
  (stop the server first; the script starts its own), copy the numbers from
  docs/measurements/persistence.md into the table, and change Setup and the
  0.19 / 0.34 / 0.15 / 0.31 / 0.12 figures in Result to match.
- Checked against the real server on 2026-12-08: register / wrong password /
  hashes only, second device gets full history, restart loses nothing, offline
  sync with synced: true, retry stored once, groups survive restart.
- If the report is over 3 pages, cut the "Server metrics display" section first
  (the demo shows it), then shorten "Design decisions".
- Where this goes in the final README is a team decision.
-->
