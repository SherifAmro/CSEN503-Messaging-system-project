// =====================================================================
// connection.js (Person 3, retry + heartbeat by Person 2): the client's
// single WebSocket to the server.
//
//  - Uses Person 2's codec, so the rest of the app only deals in plain
//    message objects and never knows whether Protocol A or B is in use.
//      Protocol A (json)   -> WebSocket TEXT frames
//      Protocol B (binary) -> WebSocket BINARY frames
//    The server tells them apart by the frame type.
//  - Reconnects by itself when the connection drops (Wi-Fi blip, server
//    restart). The app logs in again on every 'open', sending lastSeq so
//    the server can push whatever was missed (offline sync, Person 4).
//  - No message loss (Person 2): sendReliable() keeps each chat/group_msg
//    until the server's 'ack' for its msgId arrives, and sends it again
//    every 3 s with the SAME msgId. The server saves a msgId only once, so
//    a resend never creates a duplicate.
//  - Heartbeat (Person 2): after login, 'ping' every 5 s. No 'pong' for
//    10 s -> the connection is dead even if the browser hasn't noticed,
//    so drop it and reconnect.
//
// The server rejects everything before login ('login_first'), so resends
// and pings start only when the app calls resendPending() after 'auth_ok'.
// =====================================================================

import { getCodec } from '../../../protocol/index.js';

const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 5000;
const ACK_TIMEOUT_MS = 3000;  // no 'ack' within 3 s -> send the same message again
const PING_EVERY_MS = 5000;   // heartbeat interval
const PONG_TIMEOUT_MS = 10000; // no 'pong' for 10 s -> connection is dead

/**
 * @param {object} opts
 * @param {'json'|'binary'} opts.protocol  which application-layer protocol to use
 * @param {(msg: object) => void} opts.onMessage  called for every decoded message
 * @param {(status: 'connecting'|'open'|'closed') => void} opts.onStatus
 * @returns {{ send(msg: object): boolean, sendReliable(msg: object): boolean,
 *             resendPending(): number, pendingCount(): number,
 *             close(): void, protocol: string }}
 */
export function createConnection({ protocol, onMessage, onStatus }) {
  const codec = getCodec(protocol);
  let socket = null;
  let retryDelay = FIRST_RETRY_MS;
  let retryTimer = null;
  let closedOnPurpose = false;

  // Messages sent but not yet ACKed: msgId -> { msg, timer }. A Map keeps
  // insertion order, so resends go out in the order the user typed them.
  const pending = new Map();
  let loggedIn = false; // true between resendPending() and the next close
  let pingTimer = null;
  let lastPong = 0;

  function open() {
    // Same host and port as the page itself, so phones need only one address.
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${scheme}://${window.location.host}/ws`);
    socket = ws;
    ws.binaryType = 'arraybuffer'; // Protocol B frames arrive as bytes
    onStatus('connecting');

    ws.onopen = () => {
      retryDelay = FIRST_RETRY_MS;
      onStatus('open');
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = codec.decode(event.data);
      } catch (err) {
        console.warn('[connection] could not decode a message:', err.message);
        return; // one bad frame must not break the app
      }
      if (msg.type === 'ack') stopRetrying(msg.msgId); // saved by the server
      if (msg.type === 'pong') lastPong = Date.now();
      onMessage(msg);
    };

    // Ignore events from an old socket we already gave up on (heartbeat).
    ws.onclose = () => { if (ws === socket) connectionLost(); };
  }

  function connectionLost() {
    loggedIn = false;
    stopHeartbeat();
    // Keep the pending messages, but stop their timers: they go out again
    // from resendPending() after the next login.
    for (const entry of pending.values()) clearTimeout(entry.timer);
    onStatus('closed');
    if (closedOnPurpose) return;
    // Try again, waiting longer each time: 1s, 2s, 4s, then every 5s.
    retryTimer = setTimeout(open, retryDelay);
    retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
  }

  /** Encode and send. Returns false if the socket isn't open right now. */
  function send(msg) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(codec.encode(msg));
    return true;
  }

  // ---------------- no message loss: ACK + retry ----------------

  /**
   * Send a chat / group_msg that must arrive. msg.msgId is required.
   * Keeps it until its 'ack' arrives and resends it every 3 s.
   * Returns whether it went out right now (false = offline or not logged in
   * yet; it is still kept and sent after the next login).
   */
  function sendReliable(msg) {
    if (!msg.msgId) throw new Error('sendReliable needs a msgId');
    pending.set(msg.msgId, { msg, timer: null });
    return attempt(msg.msgId);
  }

  // Send one pending message now (if logged in) and start its 3 s timer.
  function attempt(msgId) {
    const entry = pending.get(msgId);
    if (!entry) return false; // already ACKed
    clearTimeout(entry.timer);
    if (!loggedIn || !send(entry.msg)) return false;
    entry.timer = setTimeout(() => attempt(msgId), ACK_TIMEOUT_MS);
    return true;
  }

  function stopRetrying(msgId) {
    const entry = pending.get(msgId);
    if (!entry) return; // a duplicate ack, or not ours
    clearTimeout(entry.timer);
    pending.delete(msgId);
  }

  /**
   * Call once after every 'auth_ok'. Resends every message that wasn't
   * ACKed, in order, and starts the heartbeat. Returns how many were resent.
   */
  function resendPending() {
    loggedIn = true;
    startHeartbeat();
    let count = 0;
    for (const msgId of pending.keys()) if (attempt(msgId)) count++;
    return count;
  }

  // ---------------- heartbeat ----------------

  function startHeartbeat() {
    stopHeartbeat(); // never two timers, e.g. after a reconnect
    lastPong = Date.now();
    pingTimer = setInterval(() => {
      if (Date.now() - lastPong > PONG_TIMEOUT_MS) return dropDeadSocket();
      send({ type: 'ping', t: Date.now() });
    }, PING_EVERY_MS);
  }

  function stopHeartbeat() {
    clearInterval(pingTimer);
    pingTimer = null;
  }

  // No pong for 10 s: the network is gone even though the browser may not
  // fire 'close' for a long time. Give up on this socket and reconnect now.
  function dropDeadSocket() {
    const dead = socket;
    socket = null; // its late 'close' event is now ignored
    try { dead.close(); } catch { /* already closing */ }
    connectionLost();
  }

  /** Close for good (logout); no reconnect, pending messages dropped. */
  function close() {
    closedOnPurpose = true;
    clearTimeout(retryTimer);
    stopHeartbeat();
    for (const entry of pending.values()) clearTimeout(entry.timer);
    pending.clear();
    loggedIn = false;
    if (socket) socket.close();
  }

  open();
  return {
    send, sendReliable, resendPending, close, protocol,
    pendingCount: () => pending.size,
  };
}
