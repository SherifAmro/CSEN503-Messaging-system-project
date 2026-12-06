# Person 3 status: React UI + group chat

Branch: `person3-client`. Up to date with `main` as of 2026-12-06 (merged, no conflicts left), so it can be merged into `main` directly.

## Done
- React + Vite client in `client/`, mobile-first (one column, 44px tap targets, no zoom on input focus, dark mode)
- Login / register screen with a **Protocol A (JSON) / B (binary)** switch, using Person 2's `getCodec()`
- Chat list: groups + people, online/offline, last-message preview
- Separate chat log per person (`u:<username>`) and per group (`g:<groupId>`)
- Messages appear live (WebSocket push → React state), no refresh
- Message status: `○` pending → `✓` sent (server `ack`) → `✓✓` delivered (`delivered` from every recipient; groups show `✓ 1/2` while waiting)
- Client sends `receipt { msgId, from }` for every chat/group_msg it receives
- Duplicates ignored by `msgId`; `lastSeq` tracked and sent in every (re)login
- Auto-reconnect (1s, 2s, 4s, then every 5s), logs in again on reconnect
- Presence: merges the server's one-user-at-a-time updates; offline users stay listed (marked offline)
- Group chat UI: create a group with a name + members, send to the group, sender names on bubbles
- `server/src/groups.js`: added `sendGroupsOnLogin(username, socket)` (Person 1's TODO) and the call in `session.js` after `auth_ok`
- Benchmark screen for my metric (chat list → "Benchmark"): N messages to a person and N to a group, alternating, one at a time; timed on the sender's clock until every recipient's `delivered` is back; avg / median / 95th pct / min / max / server-ack / lost; CSV download. Logic in `client/src/bench/runBenchmark.js`
- Report section draft: `docs/report/group-chat.md` (feature done; metric method done; results to fill in)
- **Checked against the real server on `main`** (3 browser tabs, 2 on Protocol A, 1 on B): presence, group create, group message across protocols incl. Arabic, `✓✓` after all receipts, group + members back after re-login, benchmark 20/20 delivered. No server or console errors.
- **Checked on a real phone** (2026-12-06, phone over Wi-Fi at `http://<laptop-ip>:3000` + 2 laptop tabs, both protocols): layout with keyboard open, notch/home bar, tap sizes, no zoom on input, rotation; live 1-to-1 and group chat incl. emoji + Arabic, ✓ / ✓✓; auto-reconnect after lock and Wi-Fi off/on with other users unaffected; benchmark 10 messages, 0 lost. All passed. (Messages sent while offline don't come back yet: waiting on Person 4's sync.)
- Removed my dev mock server: the real server now covers everything it did except offline sync

## In progress
- Nothing right now

## Not started
- Real latency measurements on real phones with the Benchmark screen
- Metric results in the report (table + conclusion in `docs/report/group-chat.md`)

## Needs from others
- **Person 1:** nothing to do. FYI I filled your `TODO (Person 3)` in `groups.js` and turned on the call in `session.js` (one line).
- **Person 4, one question:** for offline sync, will you read `lastSeq` from the `login` message, or do you want the client to send a separate `sync { lastSeq }` after `auth_ok`? The client currently sends it in `login` only. History after a reload won't come back until this is wired.
- **Person 4:** keep groups in SQLite (TODO at the top of `server/src/groups.js`)
- **Person 2:** client retry + client heartbeat, agreed 2026-12-06: `sendReliable(msg)` in `client/src/net/connection.js` (returns whether it went out right now), resend unacked messages only after `auth_ok` (e.g. `resendPending()` called from `App.jsx`), ping every 5 s and reconnect if no pong for 10 s. Person 2 builds this on a branch from `person3-client`.
- **Everyone:** a date when the full system runs on our phones, so I can take the latency measurements
- **Everyone:** decide where each person's report section goes in the final README/PDF (mine is ~2/3 page incl. the metric table)

## Others can use
- `groups.sendGroupsOnLogin(username, socket)`: sends one `group_created` per group the user is in
- Client conventions:
  - WebSocket URL is always `ws(s)://<page host>/ws` (the server accepts any path, so nothing to change)
  - Client `msgId` = `<username>-<ms>-<counter>-<random>` (not `crypto.randomUUID()`: browsers block it on plain `http://<laptop-ip>`)
  - Client sends `chat` / `group_msg` with `seq: null, from: null, synced: false`; the server fills those in
  - `presence` can be the full list or single-user updates; the client merges both

## How to run/test
```bash
cd server && npm install && npm start     # terminal 1: real server on port 3000
cd client && npm install && npm run dev   # terminal 2: open http://localhost:5173 (several tabs = several users)
cd client && npm run build                # makes client/dist, which the server serves at http://<laptop-ip>:3000
```

## Last updated
2026-12-06 (merged main, presence fix, tested against the real server)
