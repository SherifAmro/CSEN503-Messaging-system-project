// =====================================================================
// metrics.js  (Person 4) — the live server metrics PAGE.
//
// Person 1's server/src/stats.js does the counting (connections, messages
// and bytes in/out, per second and in total) and serves the numbers as
// JSON at GET /stats. This file SHOWS them live:
//
//   GET /metrics         -> the metrics web page (stats.html)
//   GET /metrics/stream  -> live data, pushed once per second
//
// The push uses Server-Sent Events (SSE): a normal HTTP response that
// stays open and receives one new "data: {...}" line every second. The
// browser's EventSource API reads it, so the page updates live without
// reloading, and it reconnects by itself if the server restarts.
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const stats = require('../src/stats');
const clients = require('../src/clients');

const PAGE = path.join(__dirname, 'stats.html');
const HISTORY_SECONDS = 60;

const history = []; // last 60 s: { t, messagesIn, messagesOut, activeConnections }
const streams = new Set(); // open SSE responses (one per open metrics page)

// Person 1's numbers + the names of who is online + the 60 s history.
function snapshot() {
  return { ...stats.snapshot(), users: clients.onlineUsers().sort(), history };
}

// Once per second: remember the newest numbers and push them to every page.
const timer = setInterval(() => {
  const s = stats.snapshot();
  history.push({
    t: Date.now(),
    messagesIn: s.perSecond.messagesIn,
    messagesOut: s.perSecond.messagesOut,
    activeConnections: s.activeConnections,
  });
  if (history.length > HISTORY_SECONDS) history.shift();

  const line = `data: ${JSON.stringify(snapshot())}\n\n`;
  for (const res of streams) res.write(line);
}, 1000);
timer.unref(); // this timer alone should never keep the process running

/**
 * Call first in the HTTP handler. Returns true if it answered the request.
 */
function handleHttp(req, res) {
  const url = req.url.split('?')[0];
  if (url === '/metrics' || url === '/metrics/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(PAGE)
      .on('error', () => res.end('metrics page missing')) // never crash the server
      .pipe(res);
    return true;
  }
  if (url === '/metrics/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(snapshot())}\n\n`); // show something at once
    streams.add(res);
    req.on('close', () => streams.delete(res));
    return true;
  }
  return false;
}

module.exports = { handleHttp, snapshot };
