import React, { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api } from './api.js';
import { useI18n } from './i18n.js';

export function Login({ onLogin }) {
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
        method: 'POST', body: Object.fromEntries(new FormData(event.currentTarget)),
      });
      onLogin(result);
    } catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }

  return <main className="login">
    <button className="text login-lang" type="button" onClick={toggleLang}>{lang === 'en' ? '中文' : 'EN'}</button>
    <header className="login-head">
      <img className="login-icon" src="/journal-192.png" alt="" width="72" height="72" />
      <h1>{tr('FitTwin Food Journal', 'FitTwin 餐记')}</h1>
      <p>{tr('Meals, drinks and water, kept in one quiet place.', '把每一餐、每一杯安静地记下来。')}</p>
    </header>
    <form className="sheet login-form" onSubmit={submit}>
      <h2>{register ? tr('Create account', '创建账号') : tr('Sign in', '登录')}</h2>
      <label>{tr('Username', '用户名')}<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
        minLength={3} maxLength={40} required aria-describedby={register ? 'username-format' : undefined} />
        {register && <small id="username-format">{tr('3–40 letters, digits, hyphens or underscores.', '用 3–40 个英文字母、数字、短横线或下划线。')}</small>}
      </label>
      <div className="password-field">
        <label htmlFor="journal-password">{tr('Password', '密码')}{register && <small>{tr('8–128 characters', '8–128 个字符')}</small>}</label>
        <div className="password-input">
          <input id="journal-password" name="password" type={visible ? 'text' : 'password'}
            autoComplete={register ? 'new-password' : 'current-password'} minLength={8} maxLength={128} required />
          <button type="button" className="icon" onClick={() => setVisible(open => !open)}
            aria-label={visible ? tr('Hide password', '隐藏密码') : tr('Show password', '显示密码')}>
            {visible ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        </div>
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
