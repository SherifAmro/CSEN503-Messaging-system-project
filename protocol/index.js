// =====================================================================
// index.js  (Person 2) — the protocol switch.
//
//   import { getCodec } from '../protocol/index.js';
//   const codec = getCodec('binary');      // or 'json'
//   const wire  = codec.encode({ type: 'chat', ... });
//   const msg   = codec.decode(wire);
//
// Every codec has the same 4 things: name, binary, encode(), decode(), size().
// The rest of the app never needs to know which protocol is in use.
// =====================================================================

import * as json from './json.js';
import * as binary from './binary.js';

export { MESSAGE_TYPES, VERSION } from './spec.js';
export const PROTOCOLS = { json, binary };

/** Pick a protocol by name: 'json' (Protocol A) or 'binary' (Protocol B). */
export function getCodec(name) {
  const codec = PROTOCOLS[name];
  if (!codec) throw new Error(`unknown protocol "${name}" (use "json" or "binary")`);
  return codec;
}

/**
 * Which protocol did this incoming WebSocket frame use?
 * Text frame -> Protocol A (JSON). Binary frame -> Protocol B.
 * That is how the server supports BOTH protocols at the same time.
 */
export function detectProtocol(isBinaryFrame) {
  return isBinaryFrame ? 'binary' : 'json';
}
