import { useEffect, useRef, useState } from 'react';
import MessageBubble from './MessageBubble.jsx';

// One conversation (a person or a group): its own message log + a text box.
export default function ChatWindow({ me, isGroup, title, subtitle, messages, receiptsNeeded, onSend, onBack }) {
  const [draft, setDraft] = useState('');
  const endRef = useRef(null);

  // Keep the newest message in view whenever one arrives.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  function submit(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft('');
  }

  return (
    <>
      <header className="topbar">
        <button className="back" onClick={onBack} aria-label="Back to chats">‹</button>
        <div className="topbar-title">
          <strong>{title}</strong>
          <small>{subtitle}</small>
        </div>
      </header>

      <main className="messages">
        {messages.length === 0 && <p className="empty">No messages yet. Write the first one below.</p>}
        {messages.map((m) => (
          <MessageBubble
            key={m.msgId}
            message={m}
            mine={m.from === me}
            showSender={isGroup}
            receiptsNeeded={receiptsNeeded}
          />
        ))}
        <div ref={endRef} />
      </main>

      <form className="composer" onSubmit={submit}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message"
          enterKeyHint="send"
          aria-label="Message"
        />
        <button className="primary" type="submit" disabled={!draft.trim()}>Send</button>
      </form>
    </>
  );
}
