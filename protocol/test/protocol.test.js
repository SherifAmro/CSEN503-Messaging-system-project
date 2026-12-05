// Unit tests for both protocols (Person 2). Run: cd protocol && npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { getCodec, MESSAGE_TYPES } from '../index.js';
import { encode as binEncode, decodeStream } from '../binary.js';

const TRICKY = 'مرحبا يا "صديقي" {braces} [x] | pipe \\ backslash \\n \\t literal\nreal newline\treal tab 😀 ä ñ \u0000 end';

// One realistic example of every message type.
const SAMPLES = [
  { type: 'register', username: 'mariam', password: 'p@ss "w0rd"', lastSeq: 0 },
  { type: 'login', username: 'omar', password: null, token: 'ab12cd34', lastSeq: 1234 },
  { type: 'sync', lastSeq: 99 },
  { type: 'group_create', name: 'Team 7 ✨', members: ['omar', 'youssef', 'salma'] },
  { type: 'receipt', msgId: 'f00d', from: 'omar' },
  { type: 'ping', t: 1764612345678 },
  { type: 'chat', seq: null, msgId: '9f1c2e', from: null, to: 'omar', text: TRICKY, sentAt: 1764612345678, synced: false },
  { type: 'chat', seq: 4500, msgId: '9f1c2e', from: 'mariam', to: 'omar', text: 'hi', sentAt: 1764612345678, synced: true },
  { type: 'group_msg', seq: 7, msgId: 'g1', from: 'salma', groupId: 3, text: TRICKY, sentAt: 1764612345678, synced: false },
  { type: 'auth_ok', username: 'mariam', token: 'tok', groups: [{ id: 1, name: 'A' }, { id: 2, name: 'B "b"' }] },
  { type: 'auth_error', reason: 'Wrong username or password' },
  { type: 'ack', msgId: '9f1c2e', seq: 4500 },
  { type: 'sync_done', count: 0 },
  { type: 'group_created', groupId: 3, name: 'Team', members: [] },
  { type: 'delivered', msgId: '9f1c2e', by: 'omar' },
  { type: 'presence', users: [{ username: 'omar', online: true }, { username: 'salma', online: false }] },
  { type: 'error', reason: 'x' },
  { type: 'pong', t: 0 },
];

test('every message type in the spec has a sample', () => {
  const covered = new Set(SAMPLES.map((s) => s.type));
  for (const t of Object.keys(MESSAGE_TYPES)) assert.ok(covered.has(t), `missing sample for ${t}`);
});

for (const name of ['json', 'binary']) {
  const codec = getCodec(name);

  test(`${name}: every sample survives encode -> decode unchanged`, () => {
    for (const msg of SAMPLES) assert.deepEqual(codec.decode(codec.encode(msg)), msg);
  });

  test(`${name}: special characters arrive exactly as typed`, () => {
    const out = codec.decode(codec.encode({ type: 'chat', seq: null, msgId: 'x', from: null, to: 'a', text: TRICKY, sentAt: 1, synced: false }));
    assert.equal(out.text, TRICKY);
    assert.ok(out.text.includes('\\n') && out.text.includes('\n')); // literal \n AND real newline both kept
  });

  test(`${name}: unknown type is rejected`, () => {
    assert.throws(() => codec.encode({ type: 'hack' }));
  });
}

test('binary: frames glued together are split apart again; half a frame waits', () => {
  const a = binEncode({ type: 'ack', msgId: 'one', seq: 1 });
  const b = binEncode({ type: 'ack', msgId: 'two', seq: 2 });
  const glued = new Uint8Array([...a, ...b, ...b.subarray(0, 5)]); // 2 full frames + start of a 3rd
  const { messages, rest } = decodeStream(glued);
  assert.deepEqual(messages.map((m) => m.msgId), ['one', 'two']);
  assert.equal(rest.length, 5); // kept for when the rest arrives
});

test('binary: a cut-off or corrupted frame throws instead of giving wrong data', () => {
  const codec = getCodec('binary');
  const frame = codec.encode({ type: 'chat', seq: 1, msgId: 'm', from: 'a', to: 'b', text: 'hello', sentAt: 5, synced: false });
  assert.throws(() => codec.decode(frame.subarray(0, frame.length - 2)));  // too short
  const badVersion = Uint8Array.from(frame); badVersion[4] = 99;
  assert.throws(() => codec.decode(badVersion));
});

test('binary is smaller than JSON for every sample', () => {
  for (const msg of SAMPLES) {
    const j = getCodec('json'); const b = getCodec('binary');
    assert.ok(b.size(b.encode(msg)) < j.size(j.encode(msg)), `${msg.type} not smaller`);
  }
});
