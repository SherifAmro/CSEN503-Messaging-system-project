// =====================================================================
// auth.js  (Person 4) — registration and login.
//
// Passwords are NEVER stored in plain text. We store scrypt(password, salt):
//   - salt   : 16 random bytes, different for every user, so two users with
//              the same password still get different hashes.
//   - scrypt : a deliberately slow hash (built into Node's crypto module),
//              which makes guessing passwords from a stolen DB expensive.
// To check a login we hash the typed password with the stored salt and
// compare the two hashes in constant time (timingSafeEqual).
//
// We use the ASYNC version of scrypt so hashing (~50 ms) runs on a
// background thread and never freezes the other phones' chats.
// =====================================================================

const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

const KEY_LENGTH = 32;
const USERNAME_RULE = /^[A-Za-z0-9_]{3,20}$/;

async function hashPassword(password, saltHex) {
  const key = await scrypt(password, Buffer.from(saltHex, 'hex'), KEY_LENGTH);
  return key.toString('hex');
}

/**
 * Register a new user. Returns { ok: true, token } or { ok: false, reason }.
 */
async function register(store, username, password) {
  if (typeof username !== 'string' || !USERNAME_RULE.test(username)) {
    return { ok: false, reason: 'Username must be 3-20 letters, digits or _' };
  }
  if (typeof password !== 'string' || password.length < 4) {
    return { ok: false, reason: 'Password must be at least 4 characters' };
  }
  if (store.getUser(username)) {
    return { ok: false, reason: 'Username already taken' };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await hashPassword(password, salt);
  // Check again: someone may have registered the same name while we hashed.
  if (store.getUser(username)) return { ok: false, reason: 'Username already taken' };
  store.createUser(username, hash, salt);
  return { ok: true, username, token: newSession(store, username) };
}

/**
 * Log in with EITHER a password OR a token from an earlier login.
 * Returns { ok: true, username, token } or { ok: false, reason }.
 */
async function login(store, { username, password, token }) {
  // 1) Automatic re-login after a reconnect: the phone sends its token.
  if (token) {
    const owner = store.usernameForToken(token);
    if (owner && (!username || owner === username)) {
      return { ok: true, username: owner, token };
    }
    if (!password) return { ok: false, reason: 'Session expired, please log in again' };
  }

  // 2) Normal login with a password.
  const user = typeof username === 'string' ? store.getUser(username) : null;
  if (!user || typeof password !== 'string') {
    return { ok: false, reason: 'Wrong username or password' };
  }
  const typedHash = Buffer.from(await hashPassword(password, user.salt), 'hex');
  const storedHash = Buffer.from(user.password_hash, 'hex');
  if (!crypto.timingSafeEqual(typedHash, storedHash)) {
    // Same message for "no such user" and "wrong password" on purpose:
    // it does not reveal which usernames exist.
    return { ok: false, reason: 'Wrong username or password' };
  }
  return { ok: true, username, token: newSession(store, username) };
}

function newSession(store, username) {
  const token = crypto.randomBytes(24).toString('hex');
  store.createSession(token, username);
  return token;
}

module.exports = { register, login };
