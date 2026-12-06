/**
 * Live server counters for the metrics page (Person 4 builds the page).
 *
 * The server calls the small functions below at the right moments
 * (socket opened/closed, frame received/sent). snapshot() returns all the
 * numbers at once; index.js serves it as JSON at GET /stats.
 */

const clients = require("./clients");

const startedAt = Date.now();
let activeConnections = 0;

// Running totals since the server started.
const totals = { connections: 0, messagesIn: 0, messagesOut: 0, bytesIn: 0, bytesOut: 0 };

// Rates: once a second, how much each total grew during that second.
const perSecond = { messagesIn: 0, messagesOut: 0, bytesIn: 0, bytesOut: 0 };
let previous = { ...totals };

const timer = setInterval(() => {
  for (const key of Object.keys(perSecond)) {
    perSecond[key] = totals[key] - previous[key];
  }
  previous = { ...totals };
}, 1000);
timer.unref(); // this timer alone should never keep the process running

function connectionOpened() {
  activeConnections++;
  totals.connections++;
}

function connectionClosed() {
  activeConnections--;
}

function received(bytes) {
  totals.messagesIn++;
  totals.bytesIn += bytes;
}

function sent(bytes) {
  totals.messagesOut++;
  totals.bytesOut += bytes;
}

function snapshot() {
  return {
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    activeConnections,          // open sockets, logged in or not
    onlineUsers: clients.count(), // logged-in users (one user may have 2 sockets)
    totals: { ...totals },
    perSecond: { ...perSecond },
  };
}

module.exports = { connectionOpened, connectionClosed, received, sent, snapshot };
