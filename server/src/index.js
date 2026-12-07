/**
 * Entry point for the chat server.
 *
 * Responsibilities (Person 1 — server core):
 *  - Start one HTTP server that the phones reach over the LAN (laptop IP).
 *  - Attach a WebSocket server to it (transport: TCP underneath).
 *  - Accept many simultaneous clients, track who is online.
 *  - Route each incoming message to its recipient(s).
 *  - Survive any one client disconnecting without affecting the others.
 *
 * Decoding uses Person 2's /protocol package (JSON or binary, per frame).
 * Login/presence live in session.js, routing in router.js. The database
 * and sync (Person 4) plug in at the TODO (Person 4) comments.
 */

const http = require("http");
const os = require("os");
const { WebSocketServer } = require("ws");
const { getCodec, detectProtocol } = require("../../protocol/index.js");
const clients = require("./clients");
const { routeMessage } = require("./router");
const { handleLogin, handleLogout } = require("./session");
const { sendError } = require("./send");
const { serveClient } = require("./static");
const stats = require("./stats");
const hooks = require("./hooks");
const store = require("./database");
const metrics = require("../metrics/metrics");

// Person 4: save messages in SQLite instead of the RAM-only memory store,
// so they survive a server restart and reach users who were offline.
hooks.useStore(store);

const PORT = process.env.PORT || 3000;
// How often we ping clients to detect dead sockets. A phone that vanished
// is dropped after 1-2 rounds (5-10 s); the rubric expects the connection
// count to go down "within about 10 seconds".
const HEARTBEAT_MS = 5_000;

// One HTTP server for everything: the health check, the React app, and
// (through the "upgrade" request) the WebSocket. Phones need one address.
const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, online: clients.onlineUsers() }));
    return;
  }
  // Live numbers for the metrics page; the page can fetch this every second.
  if (req.url === "/stats") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(stats.snapshot()));
    return;
  }
  // Person 4: the live metrics page (/metrics) and its data stream.
  if (metrics.handleHttp(req, res)) return;
  serveClient(req, res);
});

const wss = new WebSocketServer({ server });

wss.on("connection", (socket, req) => {
  const ip = req.socket.remoteAddress;
  socket.isAlive = true;
  socket.username = null;   // set once the client logs in (session.js)
  // Not "socket.protocol": ws already uses that name (read-only) for something else.
  socket.protocolName = "json"; // updated from each frame the client sends
  stats.connectionOpened();
  console.log(`[connect] ${ip}`);

  // A pong proves the client is still reachable.
  socket.on("pong", () => {
    socket.isAlive = true;
  });

  socket.on("message", (raw, isBinary) => {
    // The frame type tells us the protocol: text = Protocol A (JSON),
    // binary = Protocol B. Replies go back in the same protocol.
    socket.protocolName = detectProtocol(isBinary);
    stats.received(raw.length); // raw is a Buffer, so length = bytes

    let msg;
    try {
      msg = getCodec(socket.protocolName).decode(raw);
    } catch (err) {
      console.log(`[bad-format] ${socket.username || ip}: ${err.message}`);
      sendError(socket, "bad_format");
      return; // a malformed message must never crash the server
    }

    if (msg.type === "login" || msg.type === "register") {
      handleLogin(socket, msg);
      return;
    }

    if (!socket.username) {
      sendError(socket, "login_first");
      return;
    }

    routeMessage(socket, msg);
  });

  // Closing or erroring affects ONLY this socket; other clients keep going.
  // The ws library always emits "close" after an "error", so cleanup lives
  // only in "close"; doing it in both would log the user leaving twice.
  socket.on("close", () => {
    stats.connectionClosed();
    handleLogout(socket, "close");
  });
  socket.on("error", (err) => {
    console.log(`[error] ${socket.username || ip}: ${err.message}`);
  });
});

// Heartbeat: phones that lose Wi-Fi often don't send a clean close.
// Ping every client; any that didn't answer the last ping is terminated.
const heartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.isAlive) {
      socket.terminate(); // triggers "close" -> cleanup
      continue;
    }
    socket.isAlive = false;
    socket.ping();
  }
}, HEARTBEAT_MS);

wss.on("close", () => clearInterval(heartbeat));

// Listen on all interfaces (0.0.0.0) so phones on the same Wi-Fi can connect.
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server listening on port ${PORT}`);
  console.log(`Database: ${store.persist ? "ON (saved to disk)" : "OFF (in memory only)"}`);
  console.log("Phones on the same Wi-Fi: open this in the browser:");
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === "IPv4" && !a.internal) {
        console.log(`  http://${a.address}:${PORT}`);
      }
    }
  }
});
