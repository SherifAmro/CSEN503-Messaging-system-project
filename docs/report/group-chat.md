## Additional feature 1: Group chat (Person 3)

- **Features:** create a named group by picking members (creator always included, fixed at creation); each group has its own chat log; sender names shown; ✓ when the server saves a message, ✓✓ when **every** member has it (`✓ 1/2` while waiting).
- **Messages:** `group_create {name, members}` → server replies `group_created {groupId, name, members}` to every member; `group_msg {groupId, text, …}` both ways. `groupId` is assigned by the server, so it is always unique.
- **How a group message travels:**
  1. The sender's phone sends **one** `group_msg`.
  2. The server checks the sender is a member (before the `ack`, so a rejected message never looks sent), assigns `seq`, saves it once per `msgId` (a resend isn't stored twice), and replies `ack`.
  3. The server forwards it to every other member, each in that member's own protocol (A or B), so one group can mix both.
  4. Each recipient sends `receipt`; the sender gets `delivered` per member and shows ✓✓ when all have arrived.
  5. Offline members receive it through offline sync when they reconnect, since it is stored with its `groupId`.
- **Design decisions:**
  - **Server fan-out**, not the phone: one upload whatever the group size, and the server already knows members and offline state.
  - **Membership checked on the server**, so a non-member can't post with a made-up `groupId`.
  - **Members sent on login:** `auth_ok` lists only group names, so the server follows it with a `group_created` per group. This gives the phone the member count for "delivered to all", and also covers members who were offline when the group was made.
  - **Receipts kept as a set** of who confirmed, so a repeated receipt can't mark a message delivered early.
- **Code:** client `client/src/state/chatReducer.js` (chat logs, status) and `NewGroupDialog.jsx`; server `server/src/router.js` (`createGroup`, `routeGroupMsg`) and `server/src/groups.js` (membership, `sendGroupsOnLogin`).

## Metric: group chat vs one-to-one latency (Person 3)

- **Method:** the app's Benchmark screen sends N messages to one person and N to a group of 3, alternating and one at a time. Each is timed **on the sender's phone only**, from send until every recipient's receipt is back (phone clocks aren't in sync, so times from two phones are never subtracted). Group = until the **last** member answers. No receipt within 5 s = lost.
- **Setup:** like the other metrics, server and clients on one laptop (Apple M4, macOS, Node 24), so no Wi-Fi delay: the real server with the database on, 3 users in 3 browser tabs running the React app, Protocol A, 200 messages per chat, 2 runs (run 1 below; run 2 within 0.3 ms).

| ms | One-to-one | Group of 3 |
|---|---|---|
| Average | 2.4 | 2.9 |
| Median | 2.5 | 3.0 |
| 95th percentile | 3.3 | 4.1 |
| Server ack (average) | 1.8 | 1.7 |
| Lost / sent | 0 / 200 | 0 / 200 |

- **Result:** as expected, the group is slower, but only by about 0.5 ms (median +20%, p95 +25%). The server ack is the same for both (~1.8 ms), because a group message is saved to disk **once** whatever the group size; the extra time is the second copy and waiting for the slower of the 2 receipts. Nothing was lost. Over Wi-Fi each phone adds its own delay, so the gap should grow with group size, since the group waits for the slowest phone.

---
<!--
NOT PART OF THE REPORT. Before submitting, check:
- Measured 2026-12-11 on Marwan's laptop (localhost, like Sherif's and
  Mohamed's metrics). Run 2: 1-to-1 avg 2.7 / median 2.5 / p95 3.0;
  group avg 3.1 / median 3.0 / p95 3.7; ack 2.1 / 2.0; 0 lost. Optional:
  repeat on real phones over Wi-Fi and add a column.
- The combined report (docs/report.html, Sherif) has no Marwan metric yet:
  this section's metric needs to go in there (2 of 3 pages used).
- Checked against the real server on 2026-12-06: membership check before
  ack, each member gets its own protocol (A/B mixed group), ✓✓ after all
  receipts, group members resent at login.
- Checked on main on 2026-12-07 (Person 1's save-once + sync, RAM store):
  a resent group_msg is acked again with the same seq and delivered once
  (step 2); an offline member gets it on login with synced: true, then
  sync_done (step 5).
- Re-checked 2026-12-11 after Person 4's merge, database on: password
  login, group + members and the missed group message all survive a
  server restart. (The combined report already says groups live in SQLite.)
- Where this goes in the final README is a team decision.
-->
