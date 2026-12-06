import { useState } from 'react';

// Pick a name and the members, then create the group. Members are chosen
// here once; there is no "add member later" (agreed with the team).
export default function NewGroupDialog({ users, onCreate, onClose }) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState([]);

  function toggle(username) {
    setPicked((list) =>
      list.includes(username) ? list.filter((u) => u !== username) : [...list, username],
    );
  }

  function submit(event) {
    event.preventDefault();
    if (!name.trim() || picked.length === 0) return;
    onCreate(name.trim(), picked);
  }

  return (
    <div className="overlay" onClick={onClose}>
      <form
        className="sheet"
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="New group"
      >
        <h2>New group</h2>
        <label>
          Group name
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        </label>

        <p className="label">Members</p>
        <div className="pick-list">
          {users.map((u) => (
            <label key={u.username} className="pick">
              <input
                type="checkbox"
                checked={picked.includes(u.username)}
                onChange={() => toggle(u.username)}
              />
              {u.username}
              {u.online && <span className="dot" aria-label="online" />}
            </label>
          ))}
        </div>

        <div className="sheet-actions">
          <button type="button" className="link" onClick={onClose}>Cancel</button>
          <button className="primary" type="submit" disabled={!name.trim() || picked.length === 0}>
            Create ({picked.length + 1})
          </button>
        </div>
      </form>
    </div>
  );
}
