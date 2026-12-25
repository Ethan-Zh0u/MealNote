import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Login } from './Login.jsx';
import { api } from './api.js';
import { LanguageProvider, useI18n } from './i18n.js';
import { Journal } from './Journal.jsx';
import { clearReview } from './reviewRecovery.js';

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

function App() {
  const { tr } = useI18n();
  const [account, setAccount] = useState(undefined);
  const [sessionExpired, setSessionExpired] = useState(false);
  const accountRef = useRef(account);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { accountRef.current = account; }, [account]);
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
      setSessionExpired(false);
      setAccount(result.username);
    } catch (issue) {
      if (issue.status === 401) {
        device(null);
        if (accountRef.current) { setSessionExpired(true); return; }
        setSessionExpired(false);
        setAccount(null);
        return;
      }
      const prior = getDevice();
      if (prior?.expires > Date.now()) { setOffline(true); setAccount(prior.username); }
      else { setAccount(null); setError(tr('Could not reach the journal server. First sign-in requires an internet connection.', '无法连接餐记服务器。首次登录需要联网。')); }
    }
  }
  useEffect(() => {
    void check();
    function expired() { if (accountRef.current) setSessionExpired(true); }
    function sync() { void check(); }
    function disconnected() { setOffline(true); }
    function authChanged(event) {
      const message = event.data;
      const type = typeof message === 'string' ? message : message?.type;
      if (type === 'signed-out') {
        if (accountRef.current) setSessionExpired(true);
        return;
      }
      if (type !== 'signed-in') return;
      const username = typeof message === 'string' ? null : message?.username;
      if (accountRef.current && username && accountRef.current !== username) {
        setSessionExpired(true);
        return;
      }
      void check();
    }
    window.addEventListener('journal-auth-expired', expired);
    authChannel?.addEventListener('message', authChanged);
    window.addEventListener('online', sync);
    window.addEventListener('offline', disconnected);
    return () => {
      authChannel?.removeEventListener('message', authChanged);
      window.removeEventListener('journal-auth-expired', expired);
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
    authChannel?.postMessage({ type: 'signed-out' });
    try {
      await api('/auth/logout', { method: 'POST' });
      localStorage.removeItem(logoutKey);
    } catch { /* Revoke the server session on reconnect. */ }
  }
  function signIn(result) {
    const username = typeof result === 'string' ? result : result.username;
    try { localStorage.removeItem(logoutKey); } catch { /* Optional offline state. */ }
    device({ username, expires: result.expires ?? Date.now() + 30 * 86400_000 });
    setOffline(false); setError(''); setSessionExpired(false); setAccount(username);
    authChannel?.postMessage({ type: 'signed-in', username });
  }
  if (error) return <main className="login login-error"><p role="alert" className="error">{error}</p><button className="primary" onClick={check}>{tr('Retry', '重试')}</button></main>;
  if (account === undefined) return <main className="launch-splash" role="status">
    <img className="launch-mark" src="/journal-192.png" alt="" width="64" height="64" />
    <p className="launch-label">{tr('Opening journal…', '正在打开餐记…')}</p>
  </main>;
  return account ? <Journal key={account} account={account} offline={offline} signOut={signOut}
    sessionExpired={sessionExpired} onReauth={signOut} /> : <Login onLogin={signIn} />;
}

createRoot(document.getElementById('root')).render(<LanguageProvider><App /></LanguageProvider>);
