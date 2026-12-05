// =====================================================================
// spec.js  (Person 2) — THE shared message spec. One list for the whole team.
//
// Every message is a plain object with a "type" and some fields.
// Both protocols carry exactly these messages:
//   Protocol A (json.js)   writes them as JSON text
//   Protocol B (binary.js) writes them as a compact binary frame
//
// For each type:
//   code   : 1-byte number that identifies the type in Protocol B
//   fields : [name, kind] in a FIXED ORDER (Protocol B relies on the order)
//
// Field kinds:
//   'int'     whole number >= 0, or null          (e.g. seq, sentAt, groupId)
//   'str'     text (any Unicode), or null          (e.g. text, username)
//   'bool'    true / false
//   'strlist' list of strings                       (e.g. group members)
//   [ ...fields ]  list of small objects with these fields (e.g. groups)
//
// RULE: to add a field, add it at the END of its list and bump VERSION.
// =====================================================================

export const VERSION = 1;

export const MESSAGE_TYPES = {
  // ---------------- client -> server ----------------
  register:     { code: 1, fields: [['username', 'str'], ['password', 'str'], ['lastSeq', 'int']] },
  login:        { code: 2, fields: [['username', 'str'], ['password', 'str'], ['token', 'str'], ['lastSeq', 'int']] },
  sync:         { code: 6, fields: [['lastSeq', 'int']] },
  group_create: { code: 5, fields: [['name', 'str'], ['members', 'strlist']] },
  receipt:      { code: 7, fields: [['msgId', 'str'], ['from', 'str']] },  // "I received msgId from <from>"
  ping:         { code: 8, fields: [['t', 'int']] },                       // "are you still there?"

  // ------------- both directions (chat content) -------------
  // Client -> server: msgId, to/groupId, text, sentAt (seq/from/synced are null/false).
  // Server -> client: all fields filled in by the server.
  chat: {
    code: 3,
    fields: [['seq', 'int'], ['msgId', 'str'], ['from', 'str'], ['to', 'str'],
             ['text', 'str'], ['sentAt', 'int'], ['synced', 'bool']],
  },
  group_msg: {
    code: 4,
    fields: [['seq', 'int'], ['msgId', 'str'], ['from', 'str'], ['groupId', 'int'],
             ['text', 'str'], ['sentAt', 'int'], ['synced', 'bool']],
  },

  // ---------------- server -> client ----------------
  auth_ok:       { code: 20, fields: [['username', 'str'], ['token', 'str'], ['groups', [['id', 'int'], ['name', 'str']]]] },
  auth_error:    { code: 21, fields: [['reason', 'str']] },
  ack:           { code: 22, fields: [['msgId', 'str'], ['seq', 'int']] },   // "saved your message"
  sync_done:     { code: 23, fields: [['count', 'int']] },
  group_created: { code: 24, fields: [['groupId', 'int'], ['name', 'str'], ['members', 'strlist']] },
  delivered:     { code: 25, fields: [['msgId', 'str'], ['by', 'str']] },  // "<by> received your msgId"
  presence:      { code: 26, fields: [['users', [['username', 'str'], ['online', 'bool']]]] },
  error:         { code: 27, fields: [['reason', 'str']] },
  pong:          { code: 28, fields: [['t', 'int']] },
};

// Reverse lookup for Protocol B: code number -> type name.
export const TYPE_BY_CODE = Object.fromEntries(
  Object.entries(MESSAGE_TYPES).map(([name, def]) => [def.code, name]),
);
