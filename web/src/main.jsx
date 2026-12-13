import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Eye, EyeOff } from 'lucide-react';
import { api } from './api.js';
import { LanguageProvider, useI18n } from './i18n.js';
import { Journal } from './Journal.jsx';
import { clearReview } from './reviewRecovery.js';
import plate from './assets/plate.png';
import './style.css';
import './water.css';
import './ask.css';

const values = form => ({ username: form.get('username'), password: form.get('password'), invite: form.get('invite') });
const authChannel = 'BroadcastChannel' in window ? new BroadcastChannel('fittwin-journal-auth') : null;
const sessionKey = 'fittwin-journal-device';
const logoutKey = 'fittwin-journal-logout';
function pendingLogout() {
  try { return localStorage.getItem(logoutKey) === '1'; } catch { return false; }
}
function getDevice() {
  try { return JSON.parse(localStorage.getItem(sessionKey)); } catch { return null; }
}
function device(value) {
  try {
    if (value) localStorage.setItem(sessionKey, JSON.stringify(value));
    else localStorage.removeItem(sessionKey);
  } catch { /* Online login still works when the device denies local storage. */ }
}

function Login({ onLogin }) {
  const { lang, toggleLang, tr } = useI18n();
  const [register, setRegister] = useState(false);
  const [visible, setVisible] = useState(false);
  const [inviteRequired, setInviteRequired] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/auth/config').then(config => setInviteRequired(config.inviteRequired)).catch(() => {}); }, []);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const result = await api(register ? '/auth/register' : '/auth/login', {
        method: 'POST', body: values(new FormData(event.currentTarget)),
      });
      onLogin(result);
    } catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }

  return <main className="login">
    <div className="row" style={{ width: '100%', justifyContent: 'flex-end' }}>
      <button className="text" type="button" onClick={toggleLang}>{lang === 'en' ? '中文' : 'English'}</button>
    </div>
    <img src={plate} alt="" />
    <h1>{tr('FitTwin Food Journal', 'FitTwin 餐记')}</h1>
    <form className="sheet" onSubmit={submit}>
      <h2>{register ? tr('Create account', '创建账号') : tr('Sign in', '登录')}</h2>
      <label>{tr('Username', '用户名')}<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
        minLength={3} maxLength={40} required aria-describedby={register ? 'username-format' : undefined} />
        {register && <small id="username-format">{tr('3–40 letters, digits, hyphens or underscores.', '用 3–40 个英文字母、数字、短横线或下划线。')}</small>}
      </label>
      <div className="password-field">
        <label htmlFor="journal-password">{tr('Password', '密码')}{register && <small>{tr('8–128 characters', '8–128 个字符')}</small>}</label>
        <input id="journal-password" name="password" type={visible ? 'text' : 'password'}
          autoComplete={register ? 'new-password' : 'current-password'} minLength={8} maxLength={128} required />
        <button type="button" className="icon" onClick={() => setVisible(open => !open)}
          aria-label={visible ? tr('Hide password', '隐藏密码') : tr('Show password', '显示密码')}>
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {register && inviteRequired && <label>{tr('Team invite code', '组内邀请码')}<input name="invite" type="password" required /></label>}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? tr('Please wait…', '请稍候…') : register ? tr('Create account', '创建账号') : tr('Sign in', '登录')}</button>
      <button className="text" type="button" disabled={busy} onClick={() => { setRegister(!register); setVisible(false); setError(''); }}>
        {register ? tr('Already have an account? Sign in', '已有账号，去登录') : tr('Create account', '创建账号')}
      </button>
    </form>
  </main>;
}

function App() {
  const { tr } = useI18n();
  const [account, setAccount] = useState(undefined);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  async function check() {
    setError('');
    try {
      if (pendingLogout()) {
        await api('/auth/logout', { method: 'POST' });
        localStorage.removeItem(logoutKey);
        setAccount(null);
        return;
      }
      const result = await api('/auth/session');
      const prior = getDevice();
      device({ username: result.username, expires: result.expires ?? (prior?.username === result.username ? prior.expires : Date.now() + 30 * 86400_000) });
      setOffline(false);
      setAccount(result.username);
    } catch (issue) {
      if (issue.status === 401) { device(null); setAccount(null); return; }
      const prior = getDevice();
      if (prior?.expires > Date.now()) { setOffline(true); setAccount(prior.username); }
      else { setAccount(null); setError(tr('Could not reach the journal server. First sign-in requires an internet connection.', '无法连接餐记服务器。首次登录需要联网。')); }
    }
  }
  useEffect(() => {
    void check();
    function sync() { void check(); }
    function disconnected() { setOffline(true); }
    function signedOut() { clearReview(); setAccount(null); void check(); }
    authChannel?.addEventListener('message', signedOut);
    window.addEventListener('online', sync);
    window.addEventListener('offline', disconnected);
    return () => {
      authChannel?.removeEventListener('message', signedOut);
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', disconnected);
    };
  }, []);
  async function signOut() {
    clearReview();
    try { localStorage.setItem(logoutKey, '1'); } catch { /* The server can still clear the cookie. */ }
    device(null);
    history.replaceState(null, '', '/');
    setAccount(null);
    authChannel?.postMessage('session-changed');
    try {
      await api('/auth/logout', { method: 'POST' });
      localStorage.removeItem(logoutKey);
    } catch { /* Revoke the server session on reconnect. */ }
  }
  function signIn(result) {
    const username = typeof result === 'string' ? result : result.username;
    try { localStorage.removeItem(logoutKey); } catch { /* Optional offline state. */ }
    device({ username, expires: result.expires ?? Date.now() + 30 * 86400_000 });
    setOffline(false); setError(''); setAccount(username);
    authChannel?.postMessage('session-changed');
  }
  if (error) return <main className="login"><p role="alert">{error}</p><button onClick={check}>{tr('Retry', '重试')}</button></main>;
  if (account === undefined) return <main className="launch-splash" role="status">
    <div className="launch-mark">
      <svg className="launch-ring" viewBox="0 0 92 92" aria-hidden="true">
        <circle cx="46" cy="46" r="42" />
      </svg>
      <img src="/journal-192.png" alt="" width="68" height="68" />
    </div>
    <p className="launch-label">{tr('Opening journal…', '正在打开餐记…')}</p>
  </main>;
  return account ? <Journal key={account} account={account} offline={offline} signOut={signOut} /> : <Login onLogin={signIn} />;
}

createRoot(document.getElementById('root')).render(<LanguageProvider><App /></LanguageProvider>);
