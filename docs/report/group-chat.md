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
- **Setup:** <!-- FILL IN: N, protocol, phones, distance to router -->

| ms | One-to-one | Group of 3 |
|---|---|---|
| Average | <!-- --> | <!-- --> |
| Median | <!-- --> | <!-- --> |
| 95th percentile | <!-- --> | <!-- --> |
| Lost / sent | <!-- --> | <!-- --> |

- **Result:** <!-- FILL IN after measuring. Expected: group slower, because the server sends 2 copies instead of 1 and must wait for the slower of the 2 phones. Say whether the numbers confirm it and by how much. -->

---
<!--
NOT PART OF THE REPORT. Before submitting, check:
- Fill in Setup, the table and Result from the Benchmark CSV.
- Checked against the real server on 2026-12-06: membership check before
  ack, each member gets its own protocol (A/B mixed group), ✓✓ after all
  receipts, group members resent at login.
- Checked on main on 2026-12-07 (Person 1's save-once + sync, RAM store):
  a resent group_msg is acked again with the same seq and delivered once
  (step 2); an offline member gets it on login with synced: true, then
  sync_done (step 5).
- Person 4's open branch puts messages and groups in SQLite. Once merged,
  re-check step 5 with the database on, and add "groups saved in SQLite,
  so they survive a server restart" to "Design decisions".
- Where this goes in the final README is a team decision.
-->
