/**
 * The ONLY place the server turns objects into bytes and sends them.
 *
 * Each socket remembers which protocol its client speaks
 * (socket.protocolName = "json" or "binary", set in index.js from each frame
 * the client sends: text frame = JSON, binary frame = Protocol B).
 * safeSend() encodes with that protocol, so the rest of the server just
 * passes plain objects and never cares which protocol is in use.
 *
 * Protocol A (JSON) and Protocol B (binary) are Person 2's code, in /protocol.
 * That package is written as ES modules; Node 22.12+ can require() it directly.
 */

const WebSocket = require("ws");
const { getCodec } = require("../../protocol/index.js");
const stats = require("./stats");

// Send only to open sockets, and never let one bad socket throw.
// This keeps one client's problem from breaking a loop over many clients.
function safeSend(socket, obj) {
  if (socket.readyState !== WebSocket.OPEN) return;
  try {
    const codec = getCodec(socket.protocolName || "json");
    // JSON gives a string -> sent as a text frame.
    // Binary gives bytes  -> sent as a binary frame.
    const encoded = codec.encode(obj);
    socket.send(encoded);
    stats.sent(codec.size(encoded)); // bytes on the wire, for the metrics page
  } catch (err) {
    console.log(`[send-failed] ${socket.username || "?"}: ${err.message}`);
  }
}

function sendError(socket, reason) {
  safeSend(socket, { type: "error", reason });
}

module.exports = { safeSend, sendError };
