// =====================================================================
// json.js  (Person 2) — PROTOCOL A: JSON text messages.
//
// Format : one JSON object per WebSocket TEXT frame, UTF-8.
//          {"type":"chat","msgId":"a1b2...","to":"omar","text":"hi","sentAt":1764612345678}
// Rules  : - "type" is required and must be in spec.js
//          - field names are the ones in spec.js; missing optional fields = null
//          - unknown extra fields are ignored (makes it easy to extend)
// Special characters: JSON.stringify escapes " \ newline tab etc.
// (" -> \", newline -> \n) and JSON.parse turns them back, so text arrives
// exactly as typed. Message boundaries come from the WebSocket frame.
// =====================================================================

import { MESSAGE_TYPES } from './spec.js';

export const name = 'json';
export const binary = false; // sent as a WebSocket text frame

/** object -> string */
export function encode(msg) {
  if (!msg || !MESSAGE_TYPES[msg.type]) throw new Error(`json encode: unknown type "${msg && msg.type}"`);
  return JSON.stringify(msg);
}

/** string (or bytes of a string) -> object */
export function decode(data) {
  const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
  const msg = JSON.parse(text); // throws on broken JSON
  if (!msg || typeof msg !== 'object' || !MESSAGE_TYPES[msg.type]) {
    throw new Error(`json decode: unknown or missing type`);
  }
  return msg;
}

/** How many bytes this message takes on the wire (for metrics). */
export function size(encoded) {
  return new TextEncoder().encode(encoded).length;
}
