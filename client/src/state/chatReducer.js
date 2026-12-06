// =====================================================================
// chatReducer.js (Person 3): all chat state, and how each event changes it.
//
// Every conversation has its own key and its own message list, which is
// what gives each user and group a separate chat log:
//     "u:<username>"  one-to-one chat with that user
//     "g:<groupId>"   a group chat
//
// Message status shown in the UI:
//     pending   sent by us, server hasn't confirmed yet
//     sent      server saved it (got 'ack')                         -> ✓
//     delivered every recipient confirmed (got 'delivered' for all) -> ✓✓
//     received  a message someone else sent us
// =====================================================================

export const initialState = {
  me: null,       // our username, set when the server says auth_ok
  users: [],      // [{ username, online }], everyone seen this session (from 'presence')
  groups: {},     // groupId -> { id, name, members: [usernames] }
  chats: {},      // conversation key -> [message, ...] in arrival order
  msgIndex: {},   // msgId -> conversation key (find a message fast, spot duplicates)
  lastSeq: 0,     // highest server seq we have; sent on reconnect for sync
};

/** Which conversation does a chat / group_msg belong to (from our point of view)? */
export function convKeyOf(msg, me) {
  if (msg.type === 'group_msg') return `g:${msg.groupId}`;
  return `u:${msg.from === me ? msg.to : msg.from}`;
}

/** How many 'delivered' receipts a message in this conversation needs. */
export function receiptsNeeded(state, convKey) {
  if (!convKey.startsWith('g:')) return 1;
  const group = state.groups[convKey.slice(2)];
  // Everyone in the group except the sender.
  return group ? Math.max(group.members.length - 1, 1) : 1;
}

export function chatReducer(state, action) {
  const msg = action.msg;
  switch (action.type) {
    case 'auth_ok': {
      // auth_ok lists our groups without members; the members arrive in a
      // 'group_created' per group right after, so keep any we already have.
      const groups = { ...state.groups };
      for (const g of msg.groups || []) {
        groups[g.id] = { id: g.id, name: g.name, members: groups[g.id]?.members || [] };
      }
      // Mark everyone offline; the fresh online list arrives right after.
      // (Someone may have left while we were disconnected.)
      const users = state.users.map((u) => ({ ...u, online: false }));
      return { ...state, me: msg.username, groups, users };
    }

    case 'group_created':
      return {
        ...state,
        groups: {
          ...state.groups,
          [msg.groupId]: { id: msg.groupId, name: msg.name, members: msg.members || [] },
        },
      };

    // The server sends the full online list once after login, then one
    // update per user who comes online or goes offline. So MERGE each
    // update into what we have: someone who goes offline stays in the
    // list (marked offline) so you can still message them.
    case 'presence': {
      const byName = new Map(state.users.map((u) => [u.username, u]));
      for (const u of msg.users || []) byName.set(u.username, { username: u.username, online: u.online });
      return { ...state, users: [...byName.values()] };
    }

    // We just sent something: show it straight away as 'pending'.
    case 'outgoing':
      return addMessage(state, action.convKey, {
        ...action.message,
        seq: null,
        status: 'pending',
        deliveredTo: [],
      });

    // A chat / group_msg from the server: live, or replayed by offline sync.
    case 'incoming': {
      const convKey = convKeyOf(msg, action.me);
      const lastSeq = Math.max(state.lastSeq, msg.seq ?? 0);
      const mine = msg.from === action.me;

      // Already have it: this is a duplicate, don't show it twice.
      if (state.msgIndex[msg.msgId]) {
        if (!mine) return { ...state, lastSeq };
        // Our own message coming back (e.g. after reconnect): it's saved.
        return updateMessage({ ...state, lastSeq }, msg.msgId, (m) => ({
          ...m,
          seq: msg.seq,
          status: m.status === 'pending' ? 'sent' : m.status,
        }));
      }

      return addMessage({ ...state, lastSeq }, convKey, {
        msgId: msg.msgId,
        from: msg.from,
        text: msg.text,
        sentAt: msg.sentAt,
        seq: msg.seq,
        status: mine ? 'sent' : 'received',
        deliveredTo: [],
      });
    }

    // Server saved our message.
    case 'ack':
      return updateMessage(
        { ...state, lastSeq: Math.max(state.lastSeq, msg.seq ?? 0) },
        msg.msgId,
        (m) => ({ ...m, seq: msg.seq, status: m.status === 'pending' ? 'sent' : m.status }),
      );

    // One recipient got our message. In a group we wait for all of them.
    case 'delivered':
      return updateMessage(state, msg.msgId, (m, convKey) => {
        if (m.deliveredTo.includes(msg.by)) return m; // duplicate receipt
        // Only count receipts from people the message was actually sent to,
        // so another user can't fake a ✓✓ by sending a made-up receipt.
        if (!expectedRecipients(state, convKey).includes(msg.by)) return m;
        const deliveredTo = [...m.deliveredTo, msg.by];
        const done = deliveredTo.length >= receiptsNeeded(state, convKey);
        return { ...m, deliveredTo, status: done ? 'delivered' : 'sent' };
      });

    case 'reset':
      return initialState;

    default:
      return state; // e.g. sync_done, pong: nothing to change
  }
}

// ---- helpers (state is never changed in place; React needs new objects) ----

/** Who our message in this conversation went to (everyone except us). */
function expectedRecipients(state, convKey) {
  const id = convKey.slice(2);
  if (convKey.startsWith('u:')) return [id];
  return (state.groups[id]?.members || []).filter((u) => u !== state.me);
}

function addMessage(state, convKey, message) {
  return {
    ...state,
    chats: { ...state.chats, [convKey]: [...(state.chats[convKey] || []), message] },
    msgIndex: { ...state.msgIndex, [message.msgId]: convKey },
  };
}

function updateMessage(state, msgId, change) {
  const convKey = state.msgIndex[msgId];
  if (!convKey) return state; // not a message we know about
  const list = state.chats[convKey].map((m) => (m.msgId === msgId ? change(m, convKey) : m));
  return { ...state, chats: { ...state.chats, [convKey]: list } };
}
