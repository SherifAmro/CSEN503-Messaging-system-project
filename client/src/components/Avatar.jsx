// A round badge with the first letter of a name, in a colour picked from
// the name so the same person always gets the same colour.
// The colours are the 4 wire pairs of an Ethernet cable (orange, green,
// blue, brown). A group is a bundle of wires, so its badge is striped.
const WIRES = ['var(--wire-orange)', 'var(--wire-green)', 'var(--wire-blue)', 'var(--wire-brown)'];

export default function Avatar({ name, group = false, online }) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      className={`avatar ${group ? 'avatar-group' : ''}`}
      style={{ '--wire': WIRES[hash % WIRES.length] }}
      aria-hidden="true"
    >
      {name.charAt(0).toUpperCase()}
      {online && <span className="avatar-online" />}
    </span>
  );
}
