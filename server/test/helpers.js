// Test helpers (Person 4): start the team's real server (src/index.js)
// with its own database file, and drive fake phones (Protocol A, JSON).
// Uses Node's built-in WebSocket client (Node >= 22), so tests need no extra packages.

const { spawn } = require('node:child_process');
const path = require('node:path');

let nextPort = 3900 + Math.floor(Math.random() * 500);

/** Start the real server in a child process. Resolves when it is listening. */
function startServer({ persist = true, dbFile, port = nextPort++ } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'index.js')], {
      env: { ...process.env, PORT: String(port), PERSIST: persist ? 'on' : 'off', DB_FILE: dbFile || '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => {
      if (String(d).includes('Server listening')) resolve({ child, port, url: `ws://127.0.0.1:${port}` });
    });
    child.on('exit', (code) => reject(new Error('server exited ' + code)));
  });
}

function stopServer(srv) {
  return new Promise((resolve) => {
    if (srv.child.exitCode !== null) return resolve();
    srv.child.removeAllListeners('exit');
    srv.child.on('exit', resolve);
    srv.child.kill('SIGTERM');
  });
}

/** A fake phone: connect, keep every received message, wait for specific ones. */
function phone(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const inbox = [];
    const waiters = [];
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      inbox.push(msg);
      for (const w of [...waiters]) {
        if (w.pred(msg)) { waiters.splice(waiters.indexOf(w), 1); clearTimeout(w.t); w.resolve(msg); }
      }
    };
    ws.onerror = reject;
    ws.onopen = () => resolve({
      ws, inbox,
      send: (obj) => ws.send(JSON.stringify(obj)),
      waitFor(pred, ms = 3000) {
        const found = inbox.find(pred);
        if (found) return Promise.resolve(found);
        return new Promise((res, rej) => {
          const w = { pred, resolve: res, t: setTimeout(() => rej(new Error('timeout waiting')), ms) };
          waiters.push(w);
        });
      },
      close: () => new Promise((r) => { ws.onclose = r; ws.close(); }),
    });
  });
}

/** Connect and log in (registering first if `register` is true). */
async function loggedIn(url, username, { register = false, password = 'pass1234', lastSeq = 0, token } = {}) {
  const p = await phone(url);
  p.send({ type: register ? 'register' : 'login', username, password: token ? undefined : password, token, lastSeq });
  const reply = await p.waitFor((m) => m.type === 'auth_ok' || m.type === 'auth_error');
  if (reply.type === 'auth_error') throw new Error(reply.reason);
  await p.waitFor((m) => m.type === 'sync_done');
  p.token = reply.token;
  return p;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { startServer, stopServer, phone, loggedIn, sleep };
