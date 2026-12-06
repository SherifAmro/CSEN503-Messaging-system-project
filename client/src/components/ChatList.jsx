import Avatar from './Avatar.jsx';
import { formatTime } from './time.js';

// The home screen: every group and every user, each opening its own chat log.
export default function ChatList({ me, protocol, users, groups, chats, onOpen, onNewGroup, onBenchmark, onLogout }) {
  // Online people first, then by name.
  const people = [...users].sort(
    (a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username),
  );

  return (
    <>
      <header className="topbar">
        <div className="topbar-title">
          <strong>{me}</strong>
          <small>Protocol {protocol === 'binary' ? 'B · Binary' : 'A · JSON'}</small>
        </div>
        <button className="link" onClick={onBenchmark}>Benchmark</button>
        <button className="link" onClick={onLogout}>Log out</button>
      </header>

      <main className="list">
        <div className="section-head">
          <h2>Groups</h2>
          <button className="small" onClick={onNewGroup} disabled={users.length === 0}>
            + New group
          </button>
        </div>
        {groups.length === 0 && <p className="empty">No groups yet.</p>}
        {groups.map((g) => (
          <Row
            key={`g:${g.id}`}
            avatar={<Avatar name={g.name} group />}
            title={g.name}
            fallback={`${g.members.length} members`}
            last={chats[`g:${g.id}`]?.at(-1)}
            me={me}
            showSender
            onClick={() => onOpen(`g:${g.id}`)}
          />
        ))}

        <div className="section-head"><h2>People</h2></div>
        {people.length === 0 && <p className="empty">Nobody else has joined yet.</p>}
        {people.map((u) => (
          <Row
            key={`u:${u.username}`}
            avatar={<Avatar name={u.username} online={u.online} />}
            title={u.username}
            fallback={u.online ? 'online' : 'offline'}
            last={chats[`u:${u.username}`]?.at(-1)}
            me={me}
            onClick={() => onOpen(`u:${u.username}`)}
          />
        ))}
      </main>
    </>
  );
}

function Row({ avatar, title, fallback, last, me, showSender, onClick }) {
  let preview = fallback;
  if (last) {
    const who = last.from === me ? 'You: ' : showSender ? `${last.from}: ` : '';
    preview = who + last.text;
  }
  return (
    <button className="row" onClick={onClick}>
      {avatar}
      <span className="row-text">
        <span className="row-title">{title}</span>
        <span className="row-preview">{preview}</span>
      </span>
      {last && <span className="row-time">{formatTime(last.sentAt)}</span>}
    </button>
  );
}
