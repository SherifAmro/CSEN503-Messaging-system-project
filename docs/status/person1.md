# Person 1 status: server core and networking

Branch: `main` (I work directly on `main`). Person 2's protocol branch (first 3 commits) is merged in.

## Done
- `server/src/index.js`: one HTTP + WebSocket server on `0.0.0.0:3000`; prints the laptop's LAN addresses (`http://<ip>:3000`). Decodes every frame with Person 2's codec (text frame = JSON, binary frame = Protocol B) and replies in the same protocol. Bad frames get `error {bad_format}`; the server never crashes
- Disconnects: `close`/`error` clean up only that socket; ping/pong heartbeat every 10 s terminates phones that vanished without a close frame
- `server/src/clients.js`: online users → set of sockets (one user may have several devices)
- `server/src/session.js`: `login`/`register` → `auth_ok`, then missed messages, then `presence` (full list to the new user, one-user updates to everyone else; "offline" only when the last device leaves)
- `server/src/router.js`: `chat`, `group_msg` (members only, everyone except the sender), `group_create` (server assigns a number id), `receipt` → `delivered`, `ping` → `pong`, `sync`. The sender is always the logged-in username, never the client's `from`
- **Saved once per msgId:** every chat/group message is saved before the `ack`. A resent `msgId` gets `ack` again with the **original** `seq` and is **not** stored or forwarded again. If saving fails there is no ack, so the client retries
- **Offline sync:** after `auth_ok` the server reads `lastSeq` from `login` (null/0 = everything) and sends missed `chat`/`group_msg` with `synced: true`, oldest first, including group messages, then `sync_done {count}`. A later `sync {lastSeq}` does the same
- `server/src/hooks.js`: the one place the message store plugs in (`useStore`, `saveMessage`, `pushMissedMessages`, `toWireMessage`)
- `server/src/memory-store.js`: RAM store with the same two functions as Person 4's `store.js`, used until the database is plugged in
- `server/src/stats.js` + `GET /stats`: active connections, online users, totals and per-second rates for messages and bytes in/out
- `server/src/static.js`: serves `client/dist` (SPA fallback to `index.html`, blocks `../` paths), so phones need only `http://<laptop-ip>:3000`
- `server/test-client.js`: terminal client, `node test-client.js alice binary`
- **How I checked (2026-12-06):** scripted tests with 4 clients mixing JSON and binary: chat, groups, receipts, presence, bad frames, a dropped client. Save-once and offline sync were tested with my memory store **and** with Person 4's `store.js` (in-memory mode) from their branch: retries acked with the same seq and not delivered twice; an offline user got their messages on login; `lastSeq` null, 0 and N all work

- Merged Person 3's branch into `main` (2026-12-06). One conflict in `session.js`, resolved so login sends `auth_ok` → groups (`sendGroupsOnLogin`) → missed messages → presence. Checked with Person 3's built client served at `/`
- **Scalability metric:** `server/bench/scalability.js` runs 1, 2, 3, 4 clients sending at the same time (200 messages each, one every 10 ms, client i → client i+1) and records delivery latency on one clock. Results in `docs/measurements/scalability-json.md` and `scalability-binary.md` (+ `.csv`). On my laptop over localhost: average 0.3–0.4 ms for 1–4 clients in both protocols, 0 lost. Latency does not grow with the number of clients

- **Report section draft:** `docs/report/server-networking.md` (~650 words incl. metric table): network/link layer (`0.0.0.0`, LAN IP, firewall, hotspot), transport (why WebSocket over TCP, one port, both protocols, ack + save once per `msgId`), server (online users, heartbeat, `safeSend`, reconnect sync), scalability metric with results. Notes at the bottom list what to re-check before submitting

## In progress
- Nothing right now

## Not started
- Optional: run the scalability script from a second laptop over Wi-Fi (`node bench/scalability.js ws://<server-ip>:3000`) to include real network delay: why WebSocket over TCP, `0.0.0.0` + LAN IP, disconnect detection, online-user tracking

## Needs from others
- **Person 4:** plug your store in with one line at server start: `require("./hooks").useStore(createStore())` (from `server/src/`, `createStore` from `../db/store`). Your `saveMessage` / `getMessagesSince` already match what I call
- **Person 4:** move groups into SQLite (TODO at the top of `server/src/groups.js`). Keep `create`, `get`, `membersOf`, `isMember`, `groupsOf` and the `{ id, name, members }` fields (Person 3's `sendGroupsOnLogin` uses them). Until then **group messages are missing from sync when your store is used**, because your `group_members` table is empty
- **Person 4:** password/token check in `handleLogin` in `server/src/session.js` (marked `TODO (Person 4)`); right now any username logs in
- **Person 3:** nothing. Keep sending `lastSeq` in `login`; no separate `sync` needed
- **Everyone:** decide where each report section goes in the final README/PDF. Mine is ~1 page and can be cut if we run over 3 pages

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
node test-client.js alice                  # second terminal (JSON)
node test-client.js bob binary             # third terminal (Protocol B)
# in alice: "bob hi", "/group team bob", "#1 hello team"
# stats: open http://localhost:3000/stats
node bench/scalability.js ws://localhost:3000 200 json     # my metric (server must be running)
node bench/scalability.js ws://localhost:3000 200 binary
```
Needs Node 22.13+ (Person 4's `node:sqlite`).

## Last updated
2026-12-06
