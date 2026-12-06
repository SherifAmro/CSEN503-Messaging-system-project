// =====================================================================
// connection.js (Person 3): the client's single WebSocket to the server.
//
//  - Uses Person 2's codec, so the rest of the app only deals in plain
//    message objects and never knows whether Protocol A or B is in use.
//      Protocol A (json)   -> WebSocket TEXT frames
//      Protocol B (binary) -> WebSocket BINARY frames
//    The server tells them apart by the frame type.
//  - Reconnects by itself when the connection drops (Wi-Fi blip, server
//    restart). The app logs in again on every 'open', sending lastSeq so
//    the server can push whatever was missed (offline sync, Person 4).
// =====================================================================

import { getCodec } from '../../../protocol/index.js';

const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 10000;

/**
 * @param {object} opts
 * @param {'json'|'binary'} opts.protocol  which application-layer protocol to use
 * @param {(msg: object) => void} opts.onMessage  called for every decoded message
 * @param {(status: 'connecting'|'open'|'closed') => void} opts.onStatus
 * @returns {{ send(msg: object): boolean, close(): void, protocol: string }}
 */
export function createConnection({ protocol, onMessage, onStatus }) {
  const codec = getCodec(protocol);
  let socket = null;
  let retryDelay = FIRST_RETRY_MS;
  let retryTimer = null;
  let closedOnPurpose = false;

  function open() {
    // Same host and port as the page itself, so phones need only one address.
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${scheme}://${window.location.host}/ws`);
    socket.binaryType = 'arraybuffer'; // Protocol B frames arrive as bytes
    onStatus('connecting');

    socket.onopen = () => {
      retryDelay = FIRST_RETRY_MS;
      onStatus('open');
    };

    socket.onmessage = (event) => {
      let msg;
      try {
        msg = codec.decode(event.data);
      } catch (err) {
        console.warn('[connection] could not decode a message:', err.message);
        return; // one bad frame must not break the app
      }
      onMessage(msg);
    };

    socket.onclose = () => {
      onStatus('closed');
      if (closedOnPurpose) return;
      // Try again, waiting longer each time: 1s, 2s, 4s ... up to 10s.
      retryTimer = setTimeout(open, retryDelay);
      retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
    };
  }

  /** Encode and send. Returns false if the socket isn't open right now. */
  function send(msg) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(codec.encode(msg));
    return true;
  }

  /** Close for good (logout); no reconnect. */
  function close() {
    closedOnPurpose = true;
    clearTimeout(retryTimer);
    if (socket) socket.close();
  }

  open();
  return { send, close, protocol };
}
