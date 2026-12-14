import React, { useEffect, useState } from 'react';
import { Bell, BookOpen, Camera, ChevronRight, Download, LogOut, RefreshCw } from 'lucide-react';
import { notificationSubscription, worker } from './api.js';
import { useI18n } from './i18n.js';
import { Meta, Top } from './ui.jsx';

export function JournalSettings({ appUpdate, account, config, close, offline, syncState, sync, install, signOut, skills, guide }) {
  const { tr } = useI18n();
  const [notice, setNotice] = useState('');
  const [installHelp, setInstallHelp] = useState(false);
  const [notified, setNotified] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!config.pushKey || window.Notification?.permission !== 'granted') return;
    let active = true;
    worker.then(registration => registration?.pushManager?.getSubscription())
      .then(subscription => { if (active && subscription) setNotified(true); })
      .catch(() => {});
    return () => { active = false; };
  }, [config.pushKey]);
  const syncText = offline ? tr('Offline. Syncs on reconnect.', '离线，联网后自动同步')
    : syncState === 'syncing' ? tr('Syncing…', '正在同步…')
    : syncState === 'error' ? tr('Needs retry', '待重试')
    : syncState === 'synced' ? tr('Synced', '已同步') : tr('Not yet synced', '尚未同步');
  async function run(action) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try { await action(); }
    catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  return <section className="screen journal-settings">
    <Top title={tr('Settings', '设置')} back={close} />
    <div className="settings-list">
      <div className="setting"><span>{tr('Account', '账号')}</span><strong>{account}</strong></div>
      <div className="setting">
        <span>{tr('Cloud sync', '云端同步')}<small role="status">{syncText}</small></span>
        {!offline && <button className="text" type="button" disabled={syncState === 'syncing'} onClick={sync}>
          <RefreshCw size={15} />{syncState === 'error' ? tr('Retry', '重试') : tr('Sync now', '立即同步')}
        </button>}
      </div>
      {appUpdate?.version && <div className="setting">
        <span>{tr('Version', '版本')} {appUpdate.version}
          <small role="status">{{
            checking: tr('Checking…', '正在检查…'),
            current: tr('Up to date', '已是最新版'),
            ready: tr('Return home after finishing drafts to update.', '新版已就绪，处理完草稿后返回首页即可更新。'),
            error: tr('Update unavailable. Try again later.', '暂时无法更新，请稍后重试。'),
          }[appUpdate.status]}</small>
        </span>
        <button className="text" type="button" disabled={appUpdate.status === 'checking'} onClick={appUpdate.check}>
          <RefreshCw size={15} />{tr('Check for updates', '检查更新')}
        </button>
      </div>}
      <div className="setting"><span>DeepSeek</span>
        <small>{offline ? tr('Offline', '离线') : config.loading ? tr('Checking…', '正在检查…')
          : config.ai || config.questions ? tr('Configured', '已配置') : tr('Off', '未开启')}</small>
      </div>
    </div>
    <div className="settings-list">
      <button className="setting" type="button" onClick={guide}>
        <Camera size={18} />{tr('How to capture photos', '如何拍照识别')}<ChevronRight size={17} />
      </button>
      <button className="setting" type="button" onClick={skills}>
        <BookOpen size={18} />{tr('Skill library', '技能库')}<ChevronRight size={17} />
      </button>
      {config.pushKey && !notified
        ? <button className="setting" type="button" disabled={busy} onClick={() => run(async () => {
          await notificationSubscription(config.pushKey);
          setNotified(true);
        })}><Bell size={18} />{tr('Enable notifications', '开启通知')}<ChevronRight size={17} /></button>
        : <div className="setting"><Bell size={18} />{tr('Web notifications', '网页通知')}
          <small>{offline ? tr('Offline', '离线') : config.loading ? tr('Checking…', '正在检查…')
            : notified ? tr('Enabled', '已开启') : tr('Off', '未开启')}</small></div>}
      <button type="button" className="setting" disabled={busy} aria-expanded={installHelp}
        onClick={() => run(async () => setInstallHelp((await install()) ? false : !installHelp))}>
        <Download size={18} />{tr('Install web app', '安装网页 App')}<ChevronRight size={17} />
      </button>
      {installHelp && <Meta>{tr('On iPhone, open Share in Safari and choose Add to Home Screen. On Android, open the browser menu and choose Install app or Add to Home screen.',
        'iPhone 在 Safari 的分享菜单里选「添加到主屏幕」。Android 在浏览器菜单里选「安装应用」或「添加到主屏幕」。')}</Meta>}
    </div>
    {notice && <p role="alert" className="error">{notice}</p>}
    <button className="text" type="button" disabled={busy} onClick={() => run(signOut)}>
      <LogOut size={16} />{tr('Sign out', '退出登录')}
    </button>
  </section>;
}
