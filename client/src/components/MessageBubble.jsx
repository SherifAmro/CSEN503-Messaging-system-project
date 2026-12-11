import { formatTime } from './time.js';

// One message. Ours sit on the right with a status mark:
//   ○  pending    (not confirmed by the server yet)
//   ✓  sent       (server saved it)
//   ✓✓ delivered  (every recipient got it; groups show 1/2 while waiting)
export default function MessageBubble({ message, mine, showSender, receiptsNeeded }) {
  return (
    <div className={`bubble ${mine ? 'mine' : 'theirs'}`}>
      {showSender && !mine && <span className="bubble-sender">{message.from}</span>}
      <span className="bubble-text">{message.text}</span>
      <span className="bubble-meta">
        {formatTime(message.sentAt)}
        {mine && <Status message={message} needed={receiptsNeeded} />}
      </span>
    </div>
  );
}

function Status({ message, needed }) {
  const got = message.deliveredTo.length;
  if (message.status === 'pending') return <span className="status pending" title="Sending">○</span>;
  if (message.status === 'delivered') return <span className="status done" title="Delivered">✓✓</span>;
  // Sent; in a group, show how many members have it so far.
  return (
    <span className="status sent" title="Sent">
      ✓{needed > 1 && got > 0 ? ` ${got}/${needed}` : ''}
    </span>
  );
}
