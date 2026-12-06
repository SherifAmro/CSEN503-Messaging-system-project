// =====================================================================
// ids.js (Person 3): makes the msgId for every message this phone sends.
//
// The msgId lets the server and the receiving client spot a duplicate
// (the same message sent twice because of a retry) and ignore it.
//
// Why not crypto.randomUUID()? Browsers only allow it on HTTPS or
// localhost. Phones load the app over plain http://<laptop-ip>, where it
// is undefined, so it would work on the laptop and break on every phone.
// =====================================================================

let counter = 0;

/** e.g. "ali-1764612345678-3-k9x2" (user, time, counter, random) */
export function makeMsgId(username) {
  counter += 1;
  const random = Math.random().toString(36).slice(2, 6); // two tabs, same ms
  return `${username}-${Date.now()}-${counter}-${random}`;
}
