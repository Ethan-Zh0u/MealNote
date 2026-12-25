import React, { useEffect, useState } from 'react';
import { Bell, BookOpen, Check, ChevronRight, Download, Languages, LogOut, RefreshCw } from 'lucide-react';
import { LogIcon } from './LogIcon.jsx';
import { amount, validAmount, waterRange } from '../shared/nutrition.js';
import { notificationSubscription, worker } from './api.js';
import { useI18n } from './i18n.js';
import { Amount, Meta, number, Top } from './ui.jsx';

const present = value => value !== '' && value != null;

export function JournalSettings({
  appUpdate, account, config, settings = {}, onSettings,
  close, offline, syncState, sync, install, signOut, skills, guide, usuals,
}) {
  const { lang, toggleLang, tr } = useI18n();
  const [notice, setNotice] = useState('');
  const [goalNotice, setGoalNotice] = useState('');
  const [installHelp, setInstallHelp] = useState(false);
  const [notified, setNotified] = useState(false);
  const [busy, setBusy] = useState(false);

  const [weight, setWeight] = useState(settings.weight ?? '');
  const [kcalGoal, setKcalGoal] = useState(settings.kcalGoal ?? '');
  const [proteinGoal, setProteinGoal] = useState(settings.proteinGoal ?? '');
  const [waterGoal, setWaterGoal] = useState(settings.waterGoal ?? '');

  useEffect(() => {
    setWeight(settings.weight ?? '');
    setKcalGoal(settings.kcalGoal ?? '');
    setProteinGoal(settings.proteinGoal ?? '');
    setWaterGoal(settings.waterGoal ?? '');
  }, [settings.weight, settings.kcalGoal, settings.proteinGoal, settings.waterGoal]);

  useEffect(() => {
    if (!config.pushKey || window.Notification?.permission !== 'granted') return;
    let active = true;
    worker.then(registration => registration?.pushManager?.getSubscription())
      .then(subscription => { if (active && subscription) setNotified(true); })
      .catch(() => {});
    return () => { active = false; };
  }, [config.pushKey]);

  const weightRange = waterRange(weight);
  const validWeight = !present(weight) || !!weightRange;
  const parsedKcal = amount(kcalGoal);
  const validKcal = !present(kcalGoal) || (validAmount(parsedKcal) && parsedKcal >= 500 && parsedKcal <= 10000);
  const parsedProtein = amount(proteinGoal);
  const validProtein = !present(proteinGoal) || (validAmount(parsedProtein) && parsedProtein >= 10 && parsedProtein <= 500);
  const parsedWater = amount(waterGoal);
  const validWater = !present(waterGoal) || (validAmount(parsedWater) && parsedWater >= 200 && parsedWater <= 10000);
  const goalsValid = validWeight && validKcal && validProtein && validWater;
  const goalsDirty = (amount(weight) ?? null) !== (settings.weight ?? null) ||
    (parsedKcal ?? null) !== (settings.kcalGoal ?? null) ||
    (parsedProtein ?? null) !== (settings.proteinGoal ?? null) ||
    (parsedWater ?? null) !== (settings.waterGoal ?? null);
  const suggestedProtein = weightRange ? Math.max(40, Math.round(amount(weight) / 5) * 5) : 60;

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

  async function saveGoals(event) {
    event.preventDefault();
    if (!onSettings || !goalsValid || busy) return;
    setGoalNotice('');
    await run(async () => {
      await onSettings({
        weight: present(weight) ? amount(weight) : null,
        kcalGoal: present(kcalGoal) ? parsedKcal : null,
        proteinGoal: present(proteinGoal) ? parsedProtein : null,
        waterGoal: present(waterGoal) ? parsedWater : null,
      });
      setGoalNotice(tr('Goals saved.', '目标已保存。'));
    });
  }

  return <section className="screen journal-settings">
    <Top title={tr('Settings', '设置')} backDisabled={busy} back={() => {
      if (!goalsDirty || window.confirm(tr('Discard unsaved changes?', '放弃未保存的修改？'))) close();
    }} />
    {onSettings && <form className="sheet stack goal-fields" onSubmit={saveGoals}>
      <h2>{tr('Body & daily targets', '身体资料与每日目标')}</h2>
      <div className="columns">
        <Amount label={tr('Body weight (kg)', '体重 (kg)')} value={weight} max={500} placeholder="—"
          disabled={busy} onChange={v => { setWeight(v); setGoalNotice(''); }} />
        <Amount label={tr('Daily calories (kcal)', '每日热量目标 (千卡)')} value={kcalGoal} max={10000} placeholder="—"
          disabled={busy} onChange={v => { setKcalGoal(v); setGoalNotice(''); }} />
      </div>
      <div className="columns">
        <Amount label={tr('Daily protein (g)', '每日蛋白质目标 (g)')} value={proteinGoal} max={500}
          placeholder={tr(`Default ${suggestedProtein}`, `默认 ${suggestedProtein}`)}
          disabled={busy} onChange={v => { setProteinGoal(v); setGoalNotice(''); }} />
        <Amount label={tr('Daily water (mL)', '每日饮水目标 (mL)')} value={waterGoal} max={10000} placeholder="—"
          disabled={busy} onChange={v => { setWaterGoal(v); setGoalNotice(''); }} />
      </div>
      <div className="chips">
        {[1500, 2000, 2500].map(ml => <button key={ml} type="button" aria-pressed={Number(waterGoal) === ml}
          disabled={busy} onClick={() => { setWaterGoal(ml); setGoalNotice(''); }}>{number(ml)} mL</button>)}
      </div>
      {!goalsValid && <Meta>{tr('Check the entered target values.', '请核对填写的数值范围。')}</Meta>}
      {goalNotice && <p className="feedback" role="status"><Check size={15} /> {goalNotice}</p>}
      <button type="submit" className="primary" disabled={busy || !goalsValid || !goalsDirty}>
        <Check size={16} />{tr('Save targets', '保存目标')}
      </button>
    </form>}
    <div className="settings-list">
      <div className="setting"><span>{tr('Account', '账号')}</span><strong>{account}</strong></div>
      <button className="setting" type="button" onClick={toggleLang} aria-label={tr('Language · English. Switch to Chinese', '语言 · 中文。切换到英文')}>
        <Languages size={18} />{tr('Language', '语言')}<small>{lang === 'en' ? 'English' : '中文'}</small><ChevronRight size={17} />
      </button>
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
            applying: tr('Updating after this record is complete…', '当前记录完成后正在更新…'),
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
      {usuals && <button className="setting" type="button" onClick={usuals}>
        <LogIcon icon="usuals" size={20} />{tr('My usuals', '我的常用')}<ChevronRight size={17} />
      </button>}
      <button className="setting" type="button" onClick={guide}>
        <LogIcon icon="capture" size={20} />{tr('How to capture photos', '如何拍照识别')}<ChevronRight size={17} />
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
    <div className="settings-list">
      <button className="setting danger-row" type="button" disabled={busy} onClick={() => run(signOut)}>
        <LogOut size={18} />{tr('Sign out', '退出登录')}
      </button>
    </div>
  </section>;
}
