# Person 4 status: database, accounts, offline sync and metrics page

Branch: `person4-db-sync-metrics`. `main` is merged in (2026-12-06, no conflicts), so it can be merged into `main` directly.

## Done
- `server/db/schema.sql` + `server/db/store.js`: SQLite (Node's built-in `node:sqlite`) with 5 tables: `users`, `sessions`, `groups`, `group_members`, `messages`. `PERSIST=on` (default) saves to `server/data/chat.db`; `PERSIST=off` keeps it in RAM (for my metric)
- `server/src/database.js`: the one store the whole server shares
- **Messages in SQLite:** plugged into Person 1's `hooks.js` with `hooks.useStore(store)` in `index.js`. Saved once per `msgId` (`UNIQUE` + `INSERT OR IGNORE`): a retry gets the original `seq` and is not stored or delivered again. `getMessagesSince` returns everything a user missed (sent, received, and their groups' messages), oldest first, with no 1000-message cap
- **Accounts:** `server/auth/auth.js`. `register` creates the account (username 3–20 letters/digits/`_`, password ≥ 4 chars), `login` checks the token (automatic re-login) or else the password. Passwords are stored as salted scrypt hashes, never in plain text. Wired into `handleLogin` in `session.js`; `auth_ok` now carries a real token
- **Groups in SQLite:** `server/src/groups.js` keeps the same functions and fields (`create`, `get`, `membersOf`, `isMember`, `groupsOf`, `{ id, name, members }`), so Person 3's `sendGroupsOnLogin` works unchanged. Groups and members survive a restart, and offline sync now includes group messages
- **Metrics page:** `GET /metrics` shows Person 1's `stats.js` numbers live (active connections, online users and names, messages and bytes in/out per second and in total, 60-second chart). Pushed once per second with Server-Sent Events (`/metrics/stream`), no reload. `GET /stats` (JSON) is unchanged
- Updated Person 1's `test-client.js` and `bench/scalability.js` to log in with a password (bench names now use `_`, since `-` is not allowed in usernames). Checked both still work
- **Tests:** `npm run test:p4`, 11 tests against the real server (`src/index.js`): register/login/wrong password, hashes only in the DB, offline sync with `synced: true`, second device gets full history, retry stored once, nothing lost on restart, group sync, groups survive restart, special characters, token re-login, live metrics
- **My metric:** `server/bench/persistence.js` measures delivery and ack latency with persistence ON vs OFF
- **My report section:** `docs/report/registration-storage.md` (feature: what it does, how it works, design decisions, known limits; metrics page; metric with results from a test machine: disk adds ~0.19 ms per message)

## In progress
- Nothing right now

## Not started
- Optional: re-run `node bench/persistence.js 200` on the demo laptop and replace the test-machine numbers in `docs/report/registration-storage.md`

## Needs from others
- **Person 3:** nothing to change. Keep sending `lastSeq` in `login`; no separate `sync` needed. Login and register now really check the password, and `auth_error.reason` is a readable sentence (e.g. "Wrong username or password", "Username already taken")
- **Person 3 / everyone:** usernames must be 3–20 letters, digits or `_` when registering. A group member name with no account is skipped when the group is created
- **Person 1:** my report section is ready for the README: `docs/report/registration-storage.md` (~700 words incl. the metric; the hidden notes at the bottom say what to cut first)
- **Person 3:** offline sync and "saved once per msgId" are now in `main` and checked with your app, so the "waiting on Person 4" notes at the bottom of `docs/report/group-chat.md` can go. Groups are stored in SQLite, if you want to add that to your design decisions

## Others can use
- `require("./database")` (from `server/src/`): the shared store. `getUser(name)`, `getMessagesSince(name, lastSeq)`, `getGroupsOfUser(name)`, `getGroupMembers(id)`
- `PERSIST=off` and `DB_FILE=<path>` environment variables for tests and measurements

## How to run/test
```bash
cd server && npm install
npm start                 # database ON: server/data/chat.db
npm run p4:memory         # database OFF: in RAM only
npm run test:p4           # 11 tests
node bench/persistence.js 200   # my metric (starts its own server; stop yours first)
# live metrics page: http://localhost:3000/metrics
```
Needs Node 22.13+ (built-in SQLite).

## Last updated
2026-12-08
