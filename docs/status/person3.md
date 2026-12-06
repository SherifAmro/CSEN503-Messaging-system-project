# Person 3 status: React UI + group chat

Branch: `person3-client` (built on `person2-protocols`; merge Person 2's branch into `main` first, then this one)

## Done
- React + Vite client in `client/`, mobile-first (one column, 44px tap targets, no zoom on input focus, dark mode)
- Login / register screen with a **Protocol A (JSON) / B (binary)** switch, using Person 2's `getCodec()`
- Chat list: groups + people, online dots, last-message preview
- Separate chat log per person (`u:<username>`) and per group (`g:<groupId>`)
- Messages appear live (WebSocket push → React state), no refresh
- Message status: `○` pending → `✓` sent (server `ack`) → `✓✓` delivered (`delivered` from every recipient; groups show `✓ 1/2` while waiting)
- Client sends `receipt { msgId, from }` for every chat/group_msg it receives
- Duplicates ignored by `msgId`; `lastSeq` tracked and sent on every (re)login for offline sync
- Auto-reconnect (1s, 2s, 4s … max 10s), logs in again on reconnect
- Group chat: create a group with a name + members, send to the group, sender name shown on bubbles
- `server/src/groups.js`: group storage (in memory) + routing
- `client/dev/mock-server.js`: dev-only stand-in server that follows `protocol/spec.js` and uses the real `groups.js`
- Benchmark screen for my metric (chat list → "Benchmark"): sends N messages to a person and N to a group, alternating, one at a time; times each on the sender's clock from send until every recipient's `delivered` is back; shows avg / median / 95th pct / min / max / server-ack time / lost, and downloads a CSV. Logic in `client/src/bench/runBenchmark.js`. **Checked** with 3 users on the mock server: 40/40 delivered, 0 lost.
- Report section draft: `docs/report/group-chat.md` (group chat feature, done; metric method, done; results to fill in after measuring)
- **Checked** in the browser with 3 users (2 on Protocol A, 1 on B): cross-protocol DMs incl. Arabic + emoji, group create/send, `✓✓` after all group receipts, history + groups back after page reload, phone-size layout, no console errors. `npm run build` passes.

## In progress
- Nothing right now

## Not started
- Real latency measurements on real phones with the Benchmark screen (needs the real server working, see below)
- Metric results in the report (table + conclusion in `docs/report/group-chat.md`)
- Testing against Person 1's real server (so far only against the mock server)

## Needs from others
- **Whoever writes login (Person 1 / Person 4):** right after sending `auth_ok`, call
  `groups.sendGroupsOnLogin(username, socket, send)`. `send` is `(socket, msgObject) => void`. (`auth_ok` has no group members; this sends one `group_created` per group so clients get them.)
- **Person 1 (router):**
  - `group_create` → `groups.handleGroupCreate(username, msg, sendToUser)`; it throws on bad input → reply with `error`
  - `group_msg` → check `groups.isMember(msg.groupId, username)`, save + ack it exactly like `chat`, then `groups.routeGroupMessage(savedMsg, sendToUser)`
  - `sendToUser` is `(username, msgObject) => void`, sending to all that user's open sockets
- **Person 2:** client retry. `TODO (Person 2)` in `client/src/App.jsx` → `sendText()`: if no `ack` within a few seconds, resend the same object (same `msgId`)
- **Person 4:** keep groups in SQLite (`groups` + `group_members`); TODO marked at the top of `server/src/groups.js`
- **Everyone:** a date when the full system runs on our phones, so I can take the latency measurements
- **Everyone:** decide where each person's report section goes in the final README/PDF (mine is in `docs/report/group-chat.md`, ~2/3 page incl. the metric table)

## Others can use
- `server/src/groups.js` (CommonJS):
  - `handleGroupCreate(username, msg, sendToUser)` → creates the group, sends `group_created` to every member, returns the group
  - `routeGroupMessage(savedMsg, sendToUser)` → forwards to every member except `savedMsg.from`
  - `sendGroupsOnLogin(username, socket, send)` → one `group_created` per group the user is in
  - `isMember(groupId, username)`, `groupsOf(username)`, `recipientsOf(groupId, sender)`, `createGroup(creator, name, members)`
- Client conventions:
  - WebSocket URL is always `ws(s)://<page host>/ws`, so the server must serve the page and the socket on the same host and port (it already does)
  - Client `msgId` = `<username>-<ms>-<counter>-<random>` (not `crypto.randomUUID()`: browsers block it on plain `http://<laptop-ip>`)
  - Client sends `chat` / `group_msg` with `seq: null, from: null, synced: false`; the server fills those in

## How to run/test
```bash
cd client
npm install
npm run mock      # terminal 1: stand-in server on port 3000
npm run dev       # terminal 2: open http://localhost:5173 (several tabs = several users)
npm run build     # makes client/dist, which Person 1's server serves at http://<laptop-ip>:3000
```
- Against the real server: stop the mock and start `/server` on port 3000 instead. Vite forwards `/ws` to it.

## Last updated
2026-12-06 (benchmark + report draft added)
