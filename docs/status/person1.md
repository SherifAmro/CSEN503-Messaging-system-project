# Person 1 status: server core and networking

Branch: `main` (I work directly on `main`). Everyone's branches are merged in: Person 2 (protocols, client retry), Person 3 (client, groups), Person 4 (database, login, metrics page).

## Done
- `server/src/index.js`: one HTTP + WebSocket server on `0.0.0.0:3000`; prints the laptop's LAN addresses (`http://<ip>:3000`). Decodes every frame with Person 2's codec (text frame = JSON, binary frame = Protocol B) and replies in the same protocol. Bad frames get `error {bad_format}`; the server never crashes
- Disconnects: `close`/`error` clean up only that socket; ping/pong heartbeat every 5 s terminates phones that vanished without a close frame, so they leave the connection count within 5–10 s (rubric: "within about 10 seconds"). Changed from 10 s on 2026-12-07 after Person 4's note
- `server/src/clients.js`: online users → set of sockets (one user may have several devices)
- `server/src/session.js`: `login`/`register` (password/token check by Person 4) → `auth_ok`, then the user's groups (Person 3's `sendGroupsOnLogin`), then missed messages, then `presence` (full list to the new user, one-user updates to everyone else; "offline" only when the last device leaves)
- `server/src/router.js`: `chat`, `group_msg` (members only, everyone except the sender), `group_create` (server assigns a number id), `receipt` → `delivered`, `ping` → `pong`, `sync`. The sender is always the logged-in username, never the client's `from`
- **Saved once per msgId:** every chat/group message is saved before the `ack`. A resent `msgId` gets `ack` again with the **original** `seq` and is **not** stored or forwarded again. If saving fails there is no ack, so the client retries
- **Offline sync:** after `auth_ok` the server reads `lastSeq` from `login` (null/0 = everything) and sends missed `chat`/`group_msg` with `synced: true`, oldest first, including group messages, then `sync_done {count}`. A later `sync {lastSeq}` does the same
- `server/src/hooks.js`: the one place the message store plugs in (`useStore`, `saveMessage`, `pushMissedMessages`, `toWireMessage`)
- `server/src/memory-store.js`: RAM store with the same two functions as Person 4's `store.js`. Person 4 now plugs in SQLite through `hooks.useStore`, so this is only the fallback
- `server/src/stats.js` + `GET /stats`: active connections, online users, totals and per-second rates for messages and bytes in/out
- `server/src/static.js`: serves `client/dist` (SPA fallback to `index.html`, blocks `../` paths), so phones need only `http://<laptop-ip>:3000`
- `server/test-client.js`: terminal client, `node test-client.js alice binary`
- **How I checked (2026-12-06):** scripted tests with 4 clients mixing JSON and binary: chat, groups, receipts, presence, bad frames, a dropped client. Save-once and offline sync were tested with my memory store **and** with Person 4's `store.js` (in-memory mode) from their branch: retries acked with the same seq and not delivered twice; an offline user got their messages on login; `lastSeq` null, 0 and N all work

- Merged Person 3's branch into `main` (2026-12-06). One conflict in `session.js`, resolved so login sends `auth_ok` → groups (`sendGroupsOnLogin`) → missed messages → presence. Checked with Person 3's built client served at `/`
- **Scalability metric:** `server/bench/scalability.js` runs 1, 2, 3, 4 clients sending at the same time (200 messages each, one every 10 ms, client i → client i+1) and records delivery latency on one clock. Results in `docs/measurements/scalability-json.md` and `scalability-binary.md` (+ `.csv`). Re-run 2026-12-07 on the full server with the database ON: average 2.0–2.8 ms (JSON) and 1.4–2.7 ms (binary) for 1–4 clients, 0 lost; a small rise at 4 clients from disk writes. Earlier RAM-only run: flat 0.3–0.4 ms

- **Report section draft:** `docs/report/server-networking.md` (~650 words incl. metric table): network/link layer (`0.0.0.0`, LAN IP, firewall, hotspot), transport (why WebSocket over TCP, one port, both protocols, ack + save once per `msgId`), server (online users, heartbeat, `safeSend`, reconnect sync), scalability metric with results. Notes at the bottom list what to re-check before submitting

- **Final README and report (2026-12-07):** `README.md` (what it is, features, folder layout, how to run, testing, benchmarks, rebuilding the PDF, team). `docs/report.html` → `docs/report.pdf`: **2 pages**, A4, Calibri 11 pt, single-spaced, bullets. Metric 2 uses Person 2's laptop numbers (their choice, PR #9). It combines everyone's sections: system/network/transport, protocols A and B, no loss/no duplicates/sync, group chat, registration and persistence, metrics. It has 3 metrics: scalability (mine), Protocol A vs B (Person 2), persistence on vs off (Person 4). All benchmarks were re-run on the demo laptop; results are in `docs/measurements/`

## In progress
- Nothing right now. All 5 of my planned tasks, the README and the report PDF are done

## Not started
- **Decision Person 2 asked for:** keep my `server/src/send.js` (current, tested with both protocols) or switch `index.js`/`send.js` to their `server/protocol/wire.js`. Leaning to keep `send.js`: it already does per-socket protocol detection, and `wire.js`'s `PROTOCOL` switch is only needed in their test server
- **Full demo rehearsal on real phones** (all 4 phones on a hotspot, laptop as server): log in, 1-to-1 and group chat in both protocols, airplane mode on/off for reconnect + missed messages, kill one phone's tab while others keep chatting, `/metrics` on the laptop screen. Check Windows Firewall (Private network) beforehand
- **Clean the database before the demo:** stop the server and delete `server/data/` (removes bench and test accounts; everyone re-registers)
- Optional: run the scalability script from a second laptop over Wi-Fi (`cd server`, then `node bench/scalability.js ws://<real server IP>:3000`) to include real network delay
- **Oral defense prep:** re-read the parts of my files others changed: password/token login in `session.js` (Person 4), `/metrics` + `useStore` in `index.js` (Person 4), SQLite-backed `groups.js` (Person 4), `sendGroupsOnLogin` (Person 3)

## Needs from others
- **Everyone:** agree a date for the full phone rehearsal
- **Everyone:** read your part of `docs/report.pdf` and tell me what to fix (I shortened everyone's drafts to fit the page limit). Rebuild steps are in `README.md`
- **Person 3 (optional):** group vs one-to-one latency numbers. The report already has 3 metrics, but page 3 has room for a short 4th
- **Whoever proposed the shared `CLAUDE.md`** (tells each Claude to read all status files): not on any branch yet. Send it and I'll merge it into `main`
- **Person 3:** nothing. Keep sending `lastSeq` in `login`; no separate `sync` needed
- **Person 2 / Person 4:** the server heartbeat is now **5 s** (was 10 s). Please update "server heartbeat every 10 s" in `docs/report/protocols.md` (line ~89) and "pings every 10 s" in `docs/person4-guide.md` (line ~107). The client's own heartbeat (ping every 5 s, no pong for 10 s) is separate and unchanged

## Others can use
- `hooks.useStore(store)`: store needs `saveMessage({ msgId, from, to, groupId, text, sentAt })` → `{ message, duplicate }` and `getMessagesSince(username, lastSeq)` → messages oldest first
- `hooks.pushMissedMessages(socket, lastSeq)`, `hooks.toWireMessage(storedMsg, synced)` → spec `chat` / `group_msg`
- `send.safeSend(socket, obj)`: encodes in the socket's protocol, skips closed sockets, never throws; `send.sendError(socket, reason)`
- `clients.socketsOf(username)`, `clients.isOnline(username)`, `clients.onlineUsers()`, `clients.count()`
- `stats.snapshot()` / `GET /stats` → `{ uptimeSec, activeConnections, onlineUsers, totals: {connections, messagesIn, messagesOut, bytesIn, bytesOut}, perSecond: {...} }`
- `socket.username` (set at login) and `socket.protocolName` (`"json"` / `"binary"`) on every socket

## How to run/test
```powershell
cd server; npm install; npm start          # server on port 3000, prints the LAN address
node test-client.js alice                  # second terminal (JSON); password test1234
node test-client.js bob binary             # third terminal (Protocol B)
# in alice: "bob hi", "/group team bob", "#1 hello team"
# stats: open http://localhost:3000/stats (JSON) or /metrics (Person 4's live page)
node bench/scalability.js ws://localhost:3000 200 json     # my metric: run inside server/, server must be running
node bench/scalability.js ws://localhost:3000 200 binary
```
Needs Node 22.13+ (Person 4's `node:sqlite`).

## Last updated
2026-12-07
