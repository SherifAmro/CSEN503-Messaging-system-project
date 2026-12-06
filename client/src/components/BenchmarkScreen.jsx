import { useEffect, useRef, useState } from 'react';
import { runBenchmark, summarize, toCsv } from '../bench/runBenchmark.js';

// Runs my metric (group vs one-to-one latency) and shows the results.
// The timing logic and the reasons behind it are in bench/runBenchmark.js.
export default function BenchmarkScreen({ users, groups, protocol, send, subscribe, onBack }) {
  const [person, setPerson] = useState(users.find((u) => u.online)?.username || '');
  const [groupId, setGroupId] = useState(groups[0] ? String(groups[0].id) : '');
  const [count, setCount] = useState(50);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState([]);
  const [startedAt, setStartedAt] = useState(null);
  const stopRef = useRef(false);

  // Leaving this screen stops a run that's still going.
  useEffect(() => {
    stopRef.current = false;
    return () => { stopRef.current = true; };
  }, []);

  const group = groups.find((g) => String(g.id) === groupId);
  const canStart = !running && person && group && count >= 1;

  async function start() {
    const targets = [
      { kind: 'one-to-one', label: person, convKey: `u:${person}`, members: 2, needed: 1 },
      {
        kind: 'group',
        label: group.name,
        convKey: `g:${group.id}`,
        members: group.members.length,
        needed: Math.max(group.members.length - 1, 1), // everyone except me
      },
    ];
    stopRef.current = false;
    setResults([]);
    setStartedAt(new Date().toISOString());
    setRunning(true);
    await runBenchmark({
      targets,
      count,
      send,
      subscribe,
      onResult: (r) => setResults((list) => [...list, r]),
      shouldStop: () => stopRef.current,
    });
    setRunning(false);
  }

  function downloadCsv() {
    const csv = toCsv(results, { protocol, startedAt });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `latency-${protocol}-${startedAt.slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const total = count * 2;
  const dm = summarize(results, 'one-to-one');
  const grp = summarize(results, 'group');

  return (
    <>
      <header className="topbar">
        <button className="back" onClick={onBack} aria-label="Back to chats">‹</button>
        <div className="topbar-title">
          <strong>Benchmark</strong>
          <small>Group vs one-to-one latency · Protocol {protocol === 'binary' ? 'B' : 'A'}</small>
        </div>
      </header>

      <main className="bench">
        <p className="bench-note">
          Sends {count} test messages to the person and {count} to the group, alternating, one at
          a time. Each is timed on this phone from send until every recipient's receipt is back.
          Recipients must be online with the app open. Both chats will show the test messages.
        </p>

        <label>
          One-to-one with
          <select value={person} onChange={(e) => setPerson(e.target.value)} disabled={running}>
            <option value="">Choose a person</option>
            {users.map((u) => (
              <option key={u.username} value={u.username}>
                {u.username}{u.online ? '' : ' (offline)'}
              </option>
            ))}
          </select>
        </label>

        <label>
          Group
          <select value={groupId} onChange={(e) => setGroupId(e.target.value)} disabled={running}>
            <option value="">Choose a group</option>
            {groups.map((g) => (
              <option key={g.id} value={String(g.id)}>
                {g.name} ({g.members.length} members)
              </option>
            ))}
          </select>
        </label>

        <label>
          Messages per chat
          <input
            type="number"
            min="1"
            max="500"
            value={count}
            onChange={(e) => setCount(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
            disabled={running}
          />
        </label>

        {running ? (
          <button className="primary" onClick={() => { stopRef.current = true; }}>
            Stop ({results.length}/{total})
          </button>
        ) : (
          <button className="primary" onClick={start} disabled={!canStart}>
            Start
          </button>
        )}

        {results.length > 0 && (
          <>
            <table className="bench-table">
              <caption>
                Delivered latency in ms ({results.length}/{total} messages{running ? ', running…' : ''})
              </caption>
              <thead>
                <tr>
                  <th scope="col" />
                  <th scope="col">1-to-1</th>
                  <th scope="col">Group ({group?.members.length ?? '?'})</th>
                </tr>
              </thead>
              <tbody>
                <Row label="Average" a={dm.avg} b={grp.avg} />
                <Row label="Median" a={dm.median} b={grp.median} />
                <Row label="95th pct" a={dm.p95} b={grp.p95} />
                <Row label="Min" a={dm.min} b={grp.min} />
                <Row label="Max" a={dm.max} b={grp.max} />
                <Row label="Avg server ack" a={dm.avgAck} b={grp.avgAck} />
                <tr>
                  <th scope="row">Lost / sent</th>
                  <td>{dm.lost}/{dm.sent}</td>
                  <td>{grp.lost}/{grp.sent}</td>
                </tr>
              </tbody>
            </table>

            <button className="small" onClick={downloadCsv} disabled={running}>
              Download CSV
            </button>
          </>
        )}
      </main>
    </>
  );
}

function Row({ label, a, b }) {
  const show = (v) => (v === null ? '–' : v.toFixed(1));
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{show(a)}</td>
      <td>{show(b)}</td>
    </tr>
  );
}
