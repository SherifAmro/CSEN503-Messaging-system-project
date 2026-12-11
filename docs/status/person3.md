# Person 3 status: React UI + group chat

Branch: `person3-client`. PR #1 merged into `main` on 2026-12-06; the branch is up to date with `main` again (2026-12-07, includes PR #2 and #3).

## Done
- React + Vite client in `client/`, mobile-first (one column, 44px tap targets, no zoom on input focus, dark mode)
- Login / register screen with a **Protocol A (JSON) / B (binary)** switch, using Person 2's `getCodec()`
- Chat list: groups + people, online/offline, last-message preview
- Separate chat log per person (`u:<username>`) and per group (`g:<groupId>`)
- Messages appear live (WebSocket push → React state), no refresh
- Message status: `○` pending → `✓` sent (server `ack`) → `✓✓` delivered (`delivered` from every recipient; groups show `✓ 1/2` while waiting)
- Client sends `receipt { msgId, from }` for every chat/group_msg it receives
- Duplicates ignored by `msgId`; `lastSeq` tracked and sent in every (re)login (Person 1's server reads it there, so no separate `sync` is needed)
- Auto-reconnect (1s, 2s, 4s, then every 5s), logs in again on reconnect
- Retry + heartbeat in `connection.js`, added by Person 2 as agreed (in `main` via PR #2): unacked messages resent every 3 s with the same `msgId` and again after each `auth_ok`; ping every 5 s, reconnect if no pong for 10 s
- Presence: merges the server's one-user-at-a-time updates; offline users stay listed (marked offline)
- Group chat UI: create a group with a name + members, send to the group, sender names on bubbles
- `server/src/groups.js`: added `sendGroupsOnLogin(username, socket)` (Person 1's TODO) and the call in `session.js` after `auth_ok`
- Benchmark screen for my metric (chat list → "Benchmark"): N messages to a person and N to a group, alternating, one at a time; timed on the sender's clock until every recipient's `delivered` is back; avg / median / 95th pct / min / max / server-ack / lost; CSV download. Logic in `client/src/bench/runBenchmark.js`
- Report section: `docs/report/group-chat.md`, feature + metric with results
- **Metric measured** (2026-12-11, like the others: server + 3 React tabs on one laptop, database on, Protocol A, 200 + 200 messages, 2 runs): one-to-one median 2.5 ms, group of 3 median 3.0 ms, p95 3.3 vs 4.1 ms, server ack ~1.8 ms for both, 0 lost
- **Checked against the real server on `main`** (3 browser tabs, 2 on Protocol A, 1 on B): presence, group create, group message across protocols incl. Arabic, `✓✓` after all receipts, group + members back after re-login, benchmark 20/20 delivered. No server or console errors.
- **Checked on a real phone** (2026-12-06, phone over Wi-Fi at `http://<laptop-ip>:3000` + 2 laptop tabs, both protocols): layout with keyboard open, notch/home bar, tap sizes, no zoom on input, rotation; live 1-to-1 and group chat incl. emoji + Arabic, ✓ / ✓✓; auto-reconnect after lock and Wi-Fi off/on with other users unaffected; benchmark 10 messages, 0 lost. All passed. (Done before offline sync was in `main`; see below.)
- Removed my dev mock server: the real server now covers everything it did
- **Checked on `main` 2026-12-07** (scripted, 3 users): a resent group message is acked again with the same `seq` and delivered once; a member who was offline gets it on login with `synced: true`, then `sync_done`. So steps 2 and 5 in my report are true

## In progress
- Nothing right now

## Not started
- Optional: repeat the latency metric on real phones over Wi-Fi

## Needs from others
- **Person 1, 2:** nothing.
- **Person 4:** nothing. Re-tested after your merge (2026-12-11): password login, groups and missed group messages survive a restart.
- **Person 1:** the combined report (`docs/report.html`) has no metric for me yet; my group vs one-to-one latency results are in `docs/report/group-chat.md`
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
2026-12-11 (merged main incl. Person 4's database; re-tested; latency metric measured)
