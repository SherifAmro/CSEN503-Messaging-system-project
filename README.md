# CSEN 503 Real-Time Messaging System

A real-time chat app for a phone-sized web browser. One laptop runs the Node.js server; every phone on the same Wi-Fi (or phone hotspot) opens the React web app and chats through it over WebSockets.

**Report (PDF, 2 pages):** [`docs/report.pdf`](docs/report.pdf) · source: [`docs/report.html`](docs/report.html) (rebuild steps at the end of this file)

## Features

- One-to-one chat with a separate chat log per user, live updates (no refresh), status ✓ sent / ✓✓ delivered
- **Two application-layer protocols**, both running at once: Protocol A (JSON text frames) and Protocol B (custom length-prefixed binary frames). Phones on A and on B can chat with each other
- **Additional feature 1: group chat** (create a group, the server sends one copy to each member)
- **Additional feature 2: registration and persistent storage** (salted password hashes, SQLite, full history on any device, nothing lost on a server restart)
- No message loss or duplication: client retry with the same `msgId`, server saves each `msgId` once, offline sync on reconnect
- Live server metrics page: active connections, online users, messages and bytes per second

## Folder layout

| Folder | What it is | Owner |
|---|---|---|
| `server/src/` | WebSocket + HTTP server: connections, heartbeat, login/presence, routing, groups, stats | Person 1 (server core) |
| `protocol/` | Shared message spec, Protocol A (`json.js`) and Protocol B (`binary.js`), used by server and client | Person 2 (protocols) |
| `client/` | React + Vite mobile web app: login, chat list, chat logs, groups | Person 3 (client, group chat) |
| `server/db/`, `server/auth/`, `server/metrics/` | SQLite store, accounts and passwords, live metrics page | Person 4 (database, sync, metrics) |
| `server/test/`, `protocol/test/` | Automated tests | Persons 2 and 4 |
| `server/bench/`, `bench/` | Performance measurements (scalability, persistence, protocol A vs B) | Persons 1, 4, 2 |
| `docs/` | Report, measurement results, each member's status and guide | Everyone |

## How to run

Needs **Node.js 22.13 or newer** (`node --version`). Commands are for PowerShell on Windows.

1. **Install and build** (once, from the repo root):
   ```powershell
   cd server; npm install; cd ..
   cd client; npm install; npm run build; cd ..
   ```
2. **Start the server:**
   ```powershell
   cd server; npm start
   ```
   It prints the laptop's addresses, e.g. `http://192.168.1.106:3000`.
3. **Open the app on each phone** at that address (same Wi-Fi or hotspot as the laptop). Register a user, then chat. The login screen lets each phone pick Protocol A (JSON) or B (binary).
4. **Metrics:** open `http://localhost:3000/metrics` on the laptop (live page) or `/stats` (raw JSON).

Options: `$env:PERSIST="off"; npm start` keeps everything in RAM only. Data is saved in `server/data/chat.db`; delete that folder to start empty.

**If phones can't connect:** allow Node.js through Windows Firewall on *Private* networks and set the Wi-Fi to Private. Some networks (e.g. university Wi-Fi) isolate devices from each other; use a phone hotspot instead. Use the laptop's IP, never `localhost`, on a phone.

## Testing without phones

```powershell
cd server
node test-client.js alice            # terminal chat client, Protocol A (password test1234)
node test-client.js bob binary       # second terminal, Protocol B
#   in alice:  bob hi  |  /group team bob  |  #1 hello team
npm run test:p4                      # database, login, sync, restart, groups, metrics tests
npm run test:p2                      # lossy network, cross-protocol, reconnect tests
cd ../protocol; npm test             # Protocol A/B unit tests
```

For client development with hot reload: `cd client; npm run dev`, then open `http://localhost:5173` (several tabs = several users).

## Performance measurements

Run on the demo laptop with the server stopped (each script starts what it needs, except scalability):

```powershell
cd server
node bench/persistence.js 200                          # persistence ON vs OFF
npm start                                              # (other terminal) needed for the next one
node bench/scalability.js ws://localhost:3000 200 json # latency with 1-4 clients
cd ..; node bench/protocol-bench.mjs 200               # Protocol A vs B: size, latency, CPU
```

Results are written to `docs/measurements/` (protocol results to `bench/results/`).

## Rebuilding the report PDF

Edit `docs/report.html`, then print it with Microsoft Edge (no extra install needed). The rubric allows at most 3 pages, single-spaced, 11–12 pt:

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new --no-pdf-header-footer --print-to-pdf="$PWD\docs\report.pdf" "file:///$($PWD.Path.Replace('\','/'))/docs/report.html"
```

Run it from the repo root.

## Team

| Person | Part |
|---|---|
| Person 1 (SherifAmro) | Server core and networking |
| Person 2 (galalhanyy) | Application-layer protocols |
| Person 3 (marwanelquesny) | React client and group chat |
| Person 4 (mhany17) | Database, registration, offline sync and metrics |
