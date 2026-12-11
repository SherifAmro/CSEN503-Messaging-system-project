// =====================================================================
// App.jsx (Person 3): connects the screens, the state and the socket.
//
// Flow:
//   1. LoginScreen -> login(): open the WebSocket with the chosen protocol.
//   2. On every 'open' (first time AND after reconnects) send login with
//      lastSeq, so the server pushes anything we missed (offline sync).
//   3. Every server message goes through handleServerMessage() into the
//      reducer, and React re-renders: messages appear live, no refresh.
// =====================================================================

import { useReducer, useRef, useState } from 'react';
import { createConnection } from './net/connection.js';
import { chatReducer, initialState, receiptsNeeded } from './state/chatReducer.js';
import { makeMsgId } from './lib/ids.js';
import LoginScreen from './components/LoginScreen.jsx';
import ChatList from './components/ChatList.jsx';
import ChatWindow from './components/ChatWindow.jsx';
import NewGroupDialog from './components/NewGroupDialog.jsx';
import BenchmarkScreen from './components/BenchmarkScreen.jsx';

export default function App() {
  const [state, dispatch] = useReducer(chatReducer, initialState);
  const [connStatus, setConnStatus] = useState('closed');
  const [authError, setAuthError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [activeConv, setActiveConv] = useState(null); // e.g. "u:sara" or "g:3"
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showBench, setShowBench] = useState(false);

  // Refs hold values the socket callbacks need *right now*. They change
  // instantly, unlike state, which only updates on the next render.
  const connRef = useRef(null);
  const credsRef = useRef(null); // { mode, username, password, token, protocol }
  const stateRef = useRef(state);
  stateRef.current = state;
  // While the benchmark runs, it gets a copy of every 'ack' and 'delivered'.
  const benchListenerRef = useRef(null);

  // ---------------- connection ----------------

  function login(creds) {
    if (connRef.current) connRef.current.close();
    credsRef.current = { ...creds, token: null };
    setAuthError('');
    setLoggingIn(true);
    connRef.current = createConnection({
      protocol: creds.protocol,
      onMessage: handleServerMessage,
      onStatus: (status) => {
        setConnStatus(status);
        if (status === 'open') sendLogin();
      },
    });
  }

  function sendLogin() {
    const c = credsRef.current;
    connRef.current.send({
      type: c.mode, // 'login' or 'register'
      username: c.username,
      password: c.password,
      token: c.token,
      lastSeq: stateRef.current.lastSeq, // 0 on first login = send me everything
    });
  }

  function logout() {
    if (connRef.current) connRef.current.close();
    connRef.current = null;
    credsRef.current = null;
    setActiveConv(null);
    setShowBench(false);
    setLoggingIn(false);
    dispatch({ type: 'reset' });
  }

  function handleServerMessage(msg) {
    switch (msg.type) {
      case 'auth_ok':
        // Reconnects should log in, not register again.
        credsRef.current = { ...credsRef.current, mode: 'login', username: msg.username, token: msg.token };
        setLoggingIn(false);
        dispatch({ type: 'auth_ok', msg });
        // Logged in: resend anything not yet ACKed, and start the heartbeat.
        connRef.current?.resendPending();
        break;

      case 'auth_error':
        setAuthError(msg.reason || 'Login failed');
        setLoggingIn(false);
        if (connRef.current) connRef.current.close();
        connRef.current = null;
        break;

      case 'chat':
      case 'group_msg': {
        const me = credsRef.current?.username;
        dispatch({ type: 'incoming', msg, me });
        // Tell the sender we got it (even for a duplicate: their first
        // receipt may have been lost). The server forwards it as 'delivered'.
        if (msg.from !== me) {
          connRef.current?.send({ type: 'receipt', msgId: msg.msgId, from: msg.from });
        }
        break;
      }

      case 'error':
        console.warn('[server error]', msg.reason);
        break;

      default:
        // ack, delivered, presence, group_created, sync_done, pong
        if ((msg.type === 'ack' || msg.type === 'delivered') && benchListenerRef.current) {
          benchListenerRef.current(msg);
        }
        dispatch({ type: msg.type, msg });
    }
  }

  // ---------------- actions from the UI ----------------

  /**
   * Send text to a conversation ("u:<username>" or "g:<groupId>").
   * Used by the chat window and by the benchmark (same path, so the
   * benchmark measures the real thing).
   * @returns {{ msgId: string, sent: boolean }} sent = false if offline right now
   */
  function sendMessage(convKey, text) {
    const me = credsRef.current.username;
    const isGroup = convKey.startsWith('g:');
    const target = convKey.slice(2);
    const msgId = makeMsgId(me);
    const sentAt = Date.now();

    // Show it at once as 'pending', before the server has answered.
    dispatch({ type: 'outgoing', convKey, message: { msgId, from: me, text, sentAt } });

    // Fields as in protocol/spec.js. seq/from are filled in by the server.
    const wire = isGroup
      ? { type: 'group_msg', seq: null, msgId, from: null, groupId: Number(target), text, sentAt, synced: false }
      : { type: 'chat', seq: null, msgId, from: null, to: target, text, sentAt, synced: false };
    // Kept and resent every 3 s with the same msgId until the server's 'ack'
    // (Person 2's retry), so a lost message or a lost ack is never a lost message.
    const sent = Boolean(connRef.current?.sendReliable(wire));
    return { msgId, sent };
  }

  function subscribeToReceipts(listener) {
    benchListenerRef.current = listener;
    return () => { benchListenerRef.current = null; };
  }

  function createGroup(name, members) {
    const me = credsRef.current.username;
    connRef.current?.send({ type: 'group_create', name, members: [me, ...members] });
    setShowNewGroup(false);
  }

  // ---------------- screens ----------------

  if (!state.me) {
    return (
      <LoginScreen
        onSubmit={login}
        error={authError}
        busy={loggingIn}
        connStatus={connStatus}
      />
    );
  }

  const others = state.users.filter((u) => u.username !== state.me);
  const offlineBanner = connStatus !== 'open' && (
    <div className="banner" role="status">Connection lost, reconnecting…</div>
  );

  // The right-hand pane: a chat, the benchmark, or nothing yet.
  // On a phone only one of list / pane is shown at a time (CSS); on a
  // laptop the list stays on the left and the pane fills the rest.
  let pane = null;
  if (activeConv) {
    const isGroup = activeConv.startsWith('g:');
    const id = activeConv.slice(2);
    const group = isGroup ? state.groups[id] : null;
    const user = isGroup ? null : state.users.find((u) => u.username === id);
    pane = (
      <ChatWindow
        key={activeConv}
        me={state.me}
        isGroup={isGroup}
        title={isGroup ? group?.name || 'Group' : id}
        subtitle={
          isGroup
            ? (group?.members || []).join(', ')
            : user?.online ? 'online' : 'offline'
        }
        messages={state.chats[activeConv] || []}
        receiptsNeeded={receiptsNeeded(state, activeConv)}
        onSend={(text) => sendMessage(activeConv, text)}
        onBack={() => setActiveConv(null)}
      />
    );
  } else if (showBench) {
    pane = (
      <BenchmarkScreen
        users={others}
        groups={Object.values(state.groups)}
        protocol={credsRef.current?.protocol}
        send={sendMessage}
        subscribe={subscribeToReceipts}
        onBack={() => setShowBench(false)}
      />
    );
  }

  return (
    <div className={`app shell ${pane ? 'has-pane' : ''}`}>
      {offlineBanner}
      <aside className="sidebar">
        <ChatList
          me={state.me}
          protocol={credsRef.current?.protocol}
          users={others}
          groups={Object.values(state.groups)}
          chats={state.chats}
          activeConv={activeConv}
          benchOpen={showBench && !activeConv}
          onOpen={(key) => { setShowBench(false); setActiveConv(key); }}
          onNewGroup={() => setShowNewGroup(true)}
          onBenchmark={() => { setActiveConv(null); setShowBench(true); }}
          onLogout={logout}
        />
      </aside>
      <section className="pane">
        {pane || (
          <div className="pane-empty">
            <p>Pick a chat on the left to start messaging.</p>
          </div>
        )}
      </section>
      {showNewGroup && (
        <NewGroupDialog
          users={others}
          onCreate={createGroup}
          onClose={() => setShowNewGroup(false)}
        />
      )}
    </div>
  );
}
