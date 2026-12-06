// A round badge with the first letter of a name, in a colour picked from
// the name so the same person always gets the same colour.
const COLOURS = ['#1f6f5c', '#7a4fb3', '#c0582b', '#2c64b0', '#a23b6b', '#5b7a1f'];

export default function Avatar({ name, group = false, online }) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span className="avatar" style={{ background: COLOURS[hash % COLOURS.length] }} aria-hidden="true">
      {group ? '#' : name.charAt(0).toUpperCase()}
      {online && <span className="avatar-online" />}
    </span>
  );
}
