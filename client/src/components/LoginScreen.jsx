import { useState } from 'react';

// Remember the last username on this phone (a convenience only).
function savedUsername() {
  try { return localStorage.getItem('lastUsername') || ''; } catch { return ''; }
}

export default function LoginScreen({ onSubmit, error, busy, connStatus }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [username, setUsername] = useState(savedUsername);
  const [password, setPassword] = useState('');
  const [protocol, setProtocol] = useState('json'); // Protocol A | B

  function submit(event) {
    event.preventDefault();
    const name = username.trim();
    if (!name || !password) return;
    try { localStorage.setItem('lastUsername', name); } catch { /* private mode */ }
    onSubmit({ mode, username: name, password, protocol });
  }

  return (
    <div className="app login">
      <form className="login-card" onSubmit={submit}>
        <div className="cable" aria-hidden="true" />
        <h1>CSEN503 Chat</h1>
        <p className="login-sub">Messages over your local Wi-Fi, through one laptop.</p>

        <div className="segmented" role="tablist" aria-label="Log in or register">
          <button type="button" role="tab" aria-selected={mode === 'login'} onClick={() => setMode('login')}>
            Log in
          </button>
          <button type="button" role="tab" aria-selected={mode === 'register'} onClick={() => setMode('register')}>
            Register
          </button>
        </div>

        <label>
          Username
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="username"
            required
          />
        </label>

        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            required
          />
        </label>

        <fieldset className="protocol-pick">
          <legend>Protocol</legend>
          <div className="segmented">
            <button type="button" aria-pressed={protocol === 'json'} onClick={() => setProtocol('json')}>
              A · JSON
            </button>
            <button type="button" aria-pressed={protocol === 'binary'} onClick={() => setProtocol('binary')}>
              B · Binary
            </button>
          </div>
        </fieldset>

        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'Connecting…' : mode === 'login' ? 'Log in' : 'Create account'}
        </button>

        {busy && connStatus === 'closed' && (
          <p className="hint">Can't reach the server yet, still trying…</p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </div>
  );
}
