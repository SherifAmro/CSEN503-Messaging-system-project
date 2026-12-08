# Person 4: database, accounts, offline sync and metrics — guide

What Person 4 built, how it works step by step, how to run and test it,
what to write in the report, and what to say in the oral defense.

---

## 1. What I own (and where it lives)

```
server/
  db/schema.sql          the 5 tables (users, sessions, groups, group_members, messages)
  db/store.js            every database read/write, plus the PERSIST on/off switch
  auth/auth.js           register + login, salted scrypt password hashing, login tokens
  src/database.js        opens the database once; every server file shares it
  metrics/metrics.js     serves the live metrics page and pushes data every second (SSE)
  metrics/stats.html     the metrics page itself
  test/person4.test.js   11 automated tests against the real server
  test/helpers.js        starts the server and fake phones for the tests
  bench/persistence.js   my metric: latency with persistence ON vs OFF
docs/
  status/person4.md      my status file for the team
  person4-guide.md       this file
```

Where I plugged into teammates' files (small, marked "Person 4"):

| File (owner) | What I changed |
|---|---|
| `server/src/index.js` (Person 1) | `hooks.useStore(store)` so messages go to SQLite; serve `/metrics` |
| `server/src/session.js` (Person 1) | `handleLogin` now really registers / checks password or token |
| `server/src/groups.js` (Person 1, 3) | groups and members read/written in SQLite, same functions |
| `server/test-client.js`, `server/bench/scalability.js` (Person 1) | log in with a password |

Everything uses **Node.js built-ins** (`node:sqlite`, `node:crypto`, `node:http`).
Nothing to compile.

---

## 2. Run it on your laptop

1. `node -v` must be **22.13 or newer** (built-in SQLite; 22.5–22.12 only have it
   behind a flag, so the server would not start).
2. Start the server:
   ```bash
   cd server
   npm install
   npm start              # database ON: saves to server/data/chat.db
   npm run p4:memory      # database OFF: RAM only, lost on restart
   ```
   `ExperimentalWarning: SQLite is an experimental feature` is normal: it's
   Node's label for the built-in SQLite module.
3. Metrics page: `http://localhost:3000/metrics` (phone: `http://<laptop-IP>:3000/metrics`).
4. Tests: `npm run test:p4` → `pass 11, fail 0`.
5. My metric: `node bench/persistence.js 200` (it starts its own server, so stop
   yours first). Results go to `docs/measurements/persistence.md`.

---

## 3. How everything works, step by step

Follow one message through the system. Names in `code` are the real functions.

### Step 1: Registration (`auth.register`, called from `handleLogin`)
- The phone sends `{type:"register", username, password, lastSeq}`.
- Username must be 3–20 letters/digits/`_`; password at least 4 characters.
- A **random 16-byte salt** is made and `scrypt(password, salt)` computed.
- Only **the hash and the salt** go into `users`, never the password.
- A random **login token** is stored in `sessions` and sent back in `auth_ok`.
  The phone keeps it for automatic re-login.

> Why a salt? Two users with the same password get different hashes, so a stolen
> database can't be cracked with one precomputed table.
> Why scrypt? It's deliberately slow, so guessing millions of passwords is expensive.
> Why async scrypt? Hashing takes about 50 ms on a background thread, so other
> phones' messages are not held up while someone logs in.

### Step 2: Login (`auth.login`)
- With a token (automatic re-login after reconnecting): look it up in `sessions`.
- Otherwise with the password: hash what was typed with the **stored salt** and
  compare with `timingSafeEqual` (same time whether the first or last byte
  differs, so it leaks nothing).
- Unknown user and wrong password give the **same** error, "Wrong username or
  password", so attackers can't find out which usernames exist.
- If the phone disconnects while the password is being checked, it is **not**
  marked online (`socket.readyState` check in `handleLogin`).

### Step 3: Sending a message (`hooks.saveMessage` → `store.saveMessage`)
- The phone makes a unique `msgId` and sends `{type:"chat", msgId, to, text, sentAt}`.
- The server **saves it in SQLite first**; SQLite gives it the next `seq`
  (1, 2, 3 … across the whole server).
- **Then** it sends `{type:"ack", msgId, seq}` to the sender, **then** forwards
  it to the recipient's open sockets (Person 1's `saveOnce` in `router.js`).

> **Key design decision: the database is written before the ACK.** An ACK
> means "this message is safely on disk", so even if the server crashes right
> after, the message isn't lost. If saving fails, no ACK is sent and the client
> retries.

### Step 4: Duplicates (two layers)
- **Server:** `msg_id` is `UNIQUE` and inserted with `INSERT OR IGNORE`. A
  retried message changes 0 rows → `duplicate = true` → ACK again with the
  **original seq**, but **don't forward** it.
- **Client (Person 3):** ignores any `msgId` it already shows.

### Step 5: Phone goes into airplane mode
- Its socket just goes silent. Person 1's heartbeat pings every 5 s and
  terminates sockets that didn't answer, so the phone leaves the count on
  `/metrics` within 5–10 s (the rubric asks for about 10 s).
- Messages sent to that user meanwhile are **already in the database**.

### Step 6: Coming back online (offline sync)
- The phone remembers `lastSeq` = the highest `seq` it has received, and sends
  it inside `login` when it reconnects (a fresh page load sends 0 = everything).
- After `auth_ok` (and the user's groups), Person 1's `hooks.pushMissedMessages`
  calls my `store.getMessagesSince(username, lastSeq)`, one SQL query:
  ```sql
  SELECT * FROM messages
  WHERE seq > :lastSeq
    AND (to_user = :me OR from_user = :me
         OR group_id IN (SELECT group_id FROM group_members WHERE username = :me))
  ORDER BY seq
  ```
- Each row is sent as a normal `chat` / `group_msg` with `synced: true`, oldest
  first, then `{type:"sync_done", count}`. A later `{type:"sync", lastSeq}` does
  the same.
- If the database throws, the server logs `[sync-failed]` and sends `sync_done`
  with count 0: login still works and the server doesn't crash.
- Once the password check has finished, everything up to the end of the sync
  runs without an `await`, so no live message can slip in between: no gaps.

> Why does one number (`lastSeq`) work? Messages on one socket arrive in order
> (TCP guarantees it). If I have seq 57, I have everything for me up to 57;
> anything I missed is > 57.

### Step 7: Second device / full history
- A new device (or a page reload) sends `lastSeq = 0`, so the same query returns
  **the whole history**: sent **and** received messages, plus group messages.

### Step 8: Server restart
- With persistence on, everything is in `server/data/chat.db`. On restart,
  `schema.sql` runs with `IF NOT EXISTS`, so tables and data are kept.
- SQLite runs in **WAL mode** with `synchronous = FULL`: every commit is flushed
  to disk before the server continues.
- Phones reconnect, log in with their token, and sync from their `lastSeq`.
  Groups come back too (they're in the database now).

### Step 9: Groups (`server/src/groups.js` on my tables)
- `groups` + `group_members`. Creating a group is one transaction: the group and
  all members are saved, or nothing is. Names with no account are skipped.
- A group message is stored **once** with a `group_id`; members find it through
  `group_members` (the query above).

### Step 10: Metrics page (`server/metrics/metrics.js`)
- Person 1's `stats.js` counts connections, messages and bytes. My page shows
  them live.
- Every second, `metrics.js` takes a snapshot, keeps 60 s of history, and
  pushes it to every open page with **Server-Sent Events**: `/metrics/stream`
  is an HTTP response that never ends and gets one `data: {...}` line per
  second. The page's `EventSource` receives it and redraws. No reload, and it
  reconnects by itself.
- Shows: active connections, online users (count and names), messages and bytes
  in/out per second and in total, and a 60-second chart.

---

## 4. My metric: persistence ON vs OFF

**Question:** how much latency does saving each message to disk add?

**Method (put this in the report):**
- The team's real server, same code; only the switch changes: `PERSIST=on`
  (SQLite file, WAL, full sync) vs `PERSIST=off` (SQLite in RAM).
- 1 sender + 1 receiver, JSON protocol (Protocol A), 100-character messages.
- 200 messages per mode, one at a time (each waits for the previous one),
  after 20 warm-up messages that are thrown away.
- Both clients run in one process, so they share one clock (no clock-sync
  error). Measured: **ACK** (send → sender gets the ACK) and **delivery**
  (send → receiver gets the message).

**Run it on the laptop you'll demo with:**
```bash
cd server
node bench/persistence.js 200
```
Copy the table from `docs/measurements/persistence.md` into the report.

**Explanation to write:** persistence adds a fixed cost per message (one disk
commit; use your own measured number) because the server waits until the message
is on disk before it ACKs and forwards it. That's what makes "no message lost
on restart" possible. The cost is tiny compared with Wi-Fi latency between
phones (several ms), so users can't notice it. In-memory is faster but loses
every message when the server restarts.

---

## 5. Report text (bullets, copy into the PDF)

**Additional feature: registration and persistent storage**
- *What it does:* users register with a username and password, log in from any
  device, and see their full history; messages and groups survive a restart.
- *How it works:* SQLite tables `users`, `sessions`, `groups`, `group_members`,
  `messages`. Passwords stored as salted scrypt hashes. Every message is written
  to the database before it is ACKed or forwarded.
- *Main design decision:* the database is the single source of truth. Each
  message gets a server sequence number (`seq`). A device asks for "everything
  after `seq` N", so one query handles both offline sync and history on a new device.
- *Known limits:* login tokens never expire and there's no logout from other
  devices; one SQLite file can't be shared by several server machines; no HTTPS,
  so passwords travel in plain text over the LAN.

**Offline sync and no duplicates**
- The client sends the highest `seq` it has inside `login`. The server sends all
  newer messages for that user (including group messages) marked `synced: true`,
  then `sync_done`.
- Duplicates are blocked twice: `UNIQUE(msg_id)` with `INSERT OR IGNORE` on the
  server (client retries), and the client ignores `msgId`s it already has.

**Server metrics:** active connections, online users, messages and bytes per
second in each direction. Pushed to `/metrics` every second with Server-Sent Events.

---

## 6. Demo checklist (my rubric items)

| TA check | What to show |
|---|---|
| Register, log in, wrong password | Register → log in → wrong password rejected. Then show the `users` table: only hashes. |
| Log in on a second device | Laptop browser, same user → full history appears. |
| Restart the server | Ctrl+C, `npm start` again → messages and groups still there. |
| Instant sync from offline | Airplane mode on B, A sends 2–3, B back online → they appear with no tap. |
| No loss / no duplicates | Numbered messages 1, 2, 3 … → no gaps, no repeats. |
| Server metrics live | Keep `/metrics` open on the laptop during the whole demo. |

To show the hashes, in the `server` folder:
```bash
node -e "const {DatabaseSync}=require('node:sqlite');console.table(new DatabaseSync('data/chat.db').prepare('SELECT username,password_hash FROM users').all())"
```

---

## 7. Oral defense: likely questions

- **Where are passwords checked?** `server/auth/auth.js`, `login()`, `timingSafeEqual`;
  called from `handleLogin` in `server/src/session.js`.
- **Why salt?** Same password ≠ same hash. Stops precomputed-table attacks.
- **What if the server crashes after receiving a message?** If it was ACKed, it's
  on disk (save before ACK). If not ACKed, the client retries.
- **How does the phone know what it missed?** `lastSeq` in `login` → `WHERE seq > ?`.
- **Why `seq` and not timestamps?** Phone clocks differ and two messages can share
  a millisecond. `seq` is unique and only the server assigns it.
- **How do you prevent duplicates?** `UNIQUE msg_id` + `INSERT OR IGNORE` (server),
  seen-`msgId` check (client).
- **How does your code connect to Person 1's server?** One line,
  `hooks.useStore(store)`: the router and session only call `saveMessage` and
  `getMessagesSince`, so the store could be swapped without other changes.
- **How does the metrics page update without reload?** Server-Sent Events, `/metrics/stream`.
- **What does PERSIST=off change?** Only where SQLite keeps data: disk file vs RAM.
- **Group message: one copy or one per member?** One copy with a `group_id`;
  members are found through `group_members`. Saves space, and a member added
  later also sees older group messages.
