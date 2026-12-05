// =====================================================================
// binary.js  (Person 2) — PROTOCOL B: our custom length-prefixed binary frame.
//
// FRAME LAYOUT
//   +-----------+---------+------+------------------------------+
//   | length    | version | type | fields, in spec.js order     |
//   | 4 bytes   | 1 byte  | 1 B  | (no names, no quotes, no {}) |
//   +-----------+---------+------+------------------------------+
//   length  = number of bytes AFTER the length field (big-endian uint32)
//   version = spec VERSION (1). Unknown version -> rejected.
//   type    = the type's code from spec.js (e.g. chat = 3)
//
// FIELD ENCODING
//   int     : varint of (value + 1); 0 means null.
//             varint = 7 bits per byte, top bit 1 = "more bytes follow".
//             So small numbers take 1 byte, a millisecond timestamp ~6 bytes.
//   str     : varint of (byte length + 1), then the UTF-8 bytes; 0 means null.
//   bool    : 1 byte, 0 or 1.
//   strlist : varint count, then each string as 'str'.
//   list    : varint count, then each item's fields in order.
//
// WHY THIS IS SAFE FOR ANY TEXT
//   Every string is preceded by its exact byte length, so the decoder just
//   copies that many bytes. Nothing inside the text (quotes, |, \, newlines,
//   Arabic, emoji) is ever interpreted, so there is NOTHING to escape.
//
// WHY A LENGTH PREFIX IF WEBSOCKET ALREADY HAS FRAMES?
//   It makes the format self-delimiting: the decoder can check a frame is
//   complete (not cut short), and several frames can be glued together in one
//   buffer and split apart again (decodeStream). The same format would work
//   over a raw TCP socket, which is just a stream of bytes with no boundaries.
// =====================================================================

import { MESSAGE_TYPES, TYPE_BY_CODE, VERSION } from './spec.js';

export const name = 'binary';
export const binary = true; // sent as a WebSocket binary frame

const HEADER = 4; // bytes of the length field
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: true }); // reject broken UTF-8

// ---------------------------------------------------------------------
// ENCODE: object -> Uint8Array
// ---------------------------------------------------------------------
export function encode(msg) {
  const def = msg && MESSAGE_TYPES[msg.type];
  if (!def) throw new Error(`binary encode: unknown type "${msg && msg.type}"`);

  const out = new Writer();
  out.skip(HEADER);            // room for the length, filled in at the end
  out.byte(VERSION);
  out.byte(def.code);
  writeFields(out, def.fields, msg);

  const bytes = out.finish();
  new DataView(bytes.buffer, bytes.byteOffset).setUint32(0, bytes.length - HEADER); // big-endian
  return bytes;
}

// A growing byte buffer. ONE scratch buffer is reused for every message
// (encoding never runs twice at the same time in JavaScript), and only the
// finished bytes are copied out. It doubles in size if a message is too big.
let scratch = new Uint8Array(4096);
class Writer {
  constructor() { this.buf = scratch; this.pos = 0; }
  ensure(n) {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const bigger = new Uint8Array(size);
    bigger.set(this.buf.subarray(0, this.pos));
    this.buf = scratch = bigger;
  }
  skip(n) { this.ensure(n); this.pos += n; }
  byte(b) { this.ensure(1); this.buf[this.pos++] = b; }
  bytes(arr) { this.ensure(arr.length); this.buf.set(arr, this.pos); this.pos += arr.length; }
  finish() { return this.buf.slice(0, this.pos); } // copy out the finished frame
}

function writeFields(out, fields, obj) {
  for (const [field, kind] of fields) {
    const value = obj[field];
    if (kind === 'int') writeInt(out, value);
    else if (kind === 'str') writeStr(out, value);
    else if (kind === 'bool') out.byte(value ? 1 : 0);
    else if (kind === 'strlist') {
      const list = value || [];
      writeVarint(out, list.length);
      for (const s of list) writeStr(out, s);
    } else if (Array.isArray(kind)) { // list of objects
      const list = value || [];
      writeVarint(out, list.length);
      for (const item of list) writeFields(out, kind, item);
    }
  }
}

function writeInt(out, value) {
  if (value === null || value === undefined) return out.byte(0);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`binary encode: bad int ${value}`);
  writeVarint(out, value + 1);
}

function writeStr(out, value) {
  if (value === null || value === undefined) return out.byte(0);
  const str = String(value);
  // Fast path: plain English (ASCII) text is already 1 byte per character,
  // so copy the character codes directly.
  let ascii = true;
  for (let i = 0; i < str.length; i++) if (str.charCodeAt(i) > 127) { ascii = false; break; }
  if (ascii) {
    writeVarint(out, str.length + 1);
    out.ensure(str.length);
    for (let i = 0; i < str.length; i++) out.buf[out.pos++] = str.charCodeAt(i);
    return;
  }
  // Arabic, emoji, accents...: let the standard UTF-8 encoder do it.
  const bytes = utf8Encoder.encode(str);
  writeVarint(out, bytes.length + 1);
  out.bytes(bytes);
}

// Varint (LEB128): 7 bits per byte, lowest bits first. Uses arithmetic,
// not bit operators, so it works for numbers bigger than 32 bits (timestamps).
function writeVarint(out, n) {
  while (n >= 128) {
    out.byte((n % 128) + 128); // low 7 bits + "more follows" flag
    n = Math.floor(n / 128);
  }
  out.byte(n);
}

// ---------------------------------------------------------------------
// DECODE: one complete frame (Uint8Array / ArrayBuffer / Buffer) -> object
// ---------------------------------------------------------------------
export function decode(data) {
  const bytes = toBytes(data);
  const { messages, rest } = decodeStream(bytes);
  if (messages.length !== 1 || rest.length !== 0) {
    throw new Error(`binary decode: expected exactly 1 complete frame, got ${messages.length} (+${rest.length} extra bytes)`);
  }
  return messages[0];
}

/**
 * Split a buffer that may hold several frames glued together, and maybe a
 * half-received frame at the end.
 * Returns { messages: [...complete messages], rest: bytes of the incomplete tail }.
 */
export function decodeStream(data) {
  const bytes = toBytes(data);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const messages = [];
  let pos = 0;
  while (bytes.length - pos >= HEADER) {
    const bodyLength = view.getUint32(pos);
    if (bytes.length - pos - HEADER < bodyLength) break; // not all bytes here yet
    const body = bytes.subarray(pos + HEADER, pos + HEADER + bodyLength);
    messages.push(decodeBody(body));
    pos += HEADER + bodyLength;
  }
  return { messages, rest: bytes.subarray(pos) };
}

function decodeBody(body) {
  const r = { bytes: body, pos: 0 };
  const version = readByte(r);
  if (version !== VERSION) throw new Error(`binary decode: unsupported version ${version}`);
  const type = TYPE_BY_CODE[readByte(r)];
  if (!type) throw new Error('binary decode: unknown type code');
  const msg = { type, ...readFields(r, MESSAGE_TYPES[type].fields) };
  if (r.pos !== body.length) throw new Error('binary decode: extra bytes inside frame');
  return msg;
}

function readFields(r, fields) {
  const obj = {};
  for (const [field, kind] of fields) {
    if (kind === 'int') { const v = readVarint(r); obj[field] = v === 0 ? null : v - 1; }
    else if (kind === 'str') obj[field] = readStr(r);
    else if (kind === 'bool') obj[field] = readByte(r) === 1;
    else if (kind === 'strlist') {
      const n = readVarint(r);
      obj[field] = Array.from({ length: n }, () => readStr(r));
    } else if (Array.isArray(kind)) {
      const n = readVarint(r);
      obj[field] = Array.from({ length: n }, () => readFields(r, kind));
    }
  }
  return obj;
}

function readByte(r) {
  if (r.pos >= r.bytes.length) throw new Error('binary decode: frame ended too early');
  return r.bytes[r.pos++];
}

function readVarint(r) {
  let result = 0;
  let multiplier = 1;
  for (let i = 0; i < 8; i++) {
    const b = readByte(r);
    result += (b % 128) * multiplier;
    if (b < 128) return result;
    multiplier *= 128;
  }
  throw new Error('binary decode: varint too long');
}

function readStr(r) {
  const lenPlusOne = readVarint(r);
  if (lenPlusOne === 0) return null;
  const len = lenPlusOne - 1;
  if (r.pos + len > r.bytes.length) throw new Error('binary decode: string runs past end of frame');
  const s = utf8Decoder.decode(r.bytes.subarray(r.pos, r.pos + len));
  r.pos += len;
  return s;
}

// Node gives Buffer, browsers give ArrayBuffer; both become a Uint8Array.
function toBytes(data) {
  if (data instanceof Uint8Array) return data; // includes Node Buffer
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  throw new Error('binary decode: expected bytes');
}

/** How many bytes this message takes on the wire (for metrics). */
export function size(encoded) {
  return encoded.length;
}
