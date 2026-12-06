// =====================================================================
// wire.js  (Person 2) — the server's encode/decode layer.
//
// Person 1's server calls only two functions and never touches bytes:
//   const { msg, bytes } = wire.receive(ws, data, isBinary);  // in ws.on('message')
//   const bytes          = wire.send(ws, { type: 'ack', ... }); // instead of ws.send
//
// PROTOCOL SWITCH (environment variable PROTOCOL):
//   PROTOCOL=auto   (default) both protocols at the same time. Each socket
//                   uses the protocol of the FIRST frame it sends:
//                   text frame = Protocol A (JSON), binary frame = Protocol B.
//                   A JSON phone and a binary phone can chat with each other,
//                   because the server works on decoded objects in between.
//   PROTOCOL=json   only Protocol A is accepted
//   PROTOCOL=binary only Protocol B is accepted
// =====================================================================

const { getCodec, detectProtocol } = require('../../protocol/index.js');

const MODE = (process.env.PROTOCOL || 'auto').toLowerCase();
if (!['auto', 'json', 'binary'].includes(MODE)) {
  throw new Error(`PROTOCOL must be auto, json or binary (got "${MODE}")`);
}

/**
 * Decode one incoming WebSocket frame.
 * Returns { msg, bytes, protocol }. Throws if the frame is invalid or uses
 * a protocol that isn't allowed -> the caller replies with an error and
 * keeps the connection (one bad message must not kill the socket).
 */
function receive(ws, data, isBinary) {
  const protocol = detectProtocol(isBinary);
  if (MODE !== 'auto' && protocol !== MODE) {
    throw new Error(`server is running ${MODE} only, but got a ${protocol} frame`);
  }
  if (!ws.chatProtocol) ws.chatProtocol = protocol; // remember for replies
  const codec = getCodec(protocol);
  // ws gives a Buffer; for JSON turn it into text first.
  const msg = codec.decode(isBinary ? data : data.toString('utf8'));
  return { msg, bytes: data.length, protocol };
}

/**
 * Encode an object in THIS socket's protocol and send it.
 * Returns the number of bytes sent (for Person 4's metrics), 0 if not sent.
 */
function send(ws, msg) {
  if (ws.readyState !== 1 /* OPEN */) return 0;
  const codec = getCodec(ws.chatProtocol || (MODE === 'auto' ? 'json' : MODE));
  const data = codec.encode(msg);
  ws.send(data); // string -> text frame, Uint8Array -> binary frame
  return codec.size(data);
}

module.exports = { receive, send, MODE };
