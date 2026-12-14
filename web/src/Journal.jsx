import { canSwitch } from './appUpdate.js';
import { useAppUpdate } from './useAppUpdate.js';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Camera, ChevronDown, ChevronRight, Droplet, Image, PencilLine, ScanLine, Settings, Sparkles, Trash2 } from 'lucide-react';
import { api, notificationSubscription } from './api.js';
import { nutrientUnit, useI18n } from './i18n.js';
import { draftsFor, editJournal, entryTime, getLocal, localDay, recordPhotos, recordsFor, replaceDraft, sameRecordVersion } from './local.js';
import { commitEntry, deleteEntry, pushDelete, pushRecord, pushSetting, saveLocalSetting, syncAccount } from './sync.js';
import { intake, recordItems, summarize } from '../shared/nutrition.js';
import { putRecipe, recipesFor, readyRecipe } from '../shared/supplements.js';
import { withShortcutIds } from '../shared/setting-sync.js';
import { dailyAdvice } from '../shared/advice.js';
import { EntryDetails } from './EntryDetails.jsx';
import { LogIcon, QuickEntry, QuickRepeat } from './QuickEntry.jsx';
import { DailyOverview } from './DailyPlan.jsx';
import { drinkPreset, mealName, waterItem } from '../shared/journal-context.js';
import { applyUpdates } from '../shared/conversation.js';
import { newestMealFirst, validJournalDay } from '../shared/journal-date.js';
import { readReview, unsavedReview, useReviewRecovery } from './reviewRecovery.js';
import { Conversation } from './Conversation.jsx';
import { RecordEditor } from './RecordEditor.jsx';
import { blankItem } from './CatalogPicker.jsx';
import { builtInSkills, DrinkLibrary, DrinkShortcuts, DrinkSources, PendingDrink, Skills, Supplement, SupplementShelf } from './JournalTools.jsx';
import { WaterLog, WaterEdit } from './WaterLog.jsx';
import { useJournalNavigation } from './useJournalNavigation.js';
import { JournalSettings } from './JournalSettings.jsx';
import { AskPassage } from './AskMark.jsx';
import { AskEntry, Disclosure, Meta, number, portionText, time, Top } from './ui.jsx';
import plate from './assets/plate.png';
import grip from './assets/grip.png';

const dayLabel = (day, lang, short = false) => new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-GB', {
  weekday: short ? undefined : 'short', day: 'numeric', month: 'short',
  year: day.slice(0, 4) === localDay().slice(0, 4) ? undefined : 'numeric',
})
  .format(new Date(day + 'T12:00:00'));

const journalDate = value => validJournalDay(value, localDay());

// Recheck on wake as a mobile browser can suspend the midnight timer.
function useLocalToday() {
  const [today, setToday] = useState(() => localDay());
  useEffect(() => {
    let timer;
    const check = () => {
      clearTimeout(timer);
      const now = new Date();
      setToday(localDay(now));
      const midnight = new Date(now);
      midnight.setHours(24,0,0,100);
      timer = setTimeout(check, midnight - now);
    };
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, []);
  return today;
}

const Week = memo(function Week({ day, today, entries, select }) {
  const { lang, tr } = useI18n();
  const start = new Date(today + 'T12:00:00');
  start.setDate(start.getDate() - 6);
  if (day < localDay(start)) {
    start.setTime(new Date(day + 'T12:00:00').getTime());
    start.setDate(start.getDate() - 3);
  }
  const weekdays = lang === 'zh' ? ['日', '一', '二', '三', '四', '五', '六'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return <div className="week" role="group" aria-label={tr('Seven-day journal', '七天记录')}>
    {weekdays.map((_, i) => {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      const key = localDay(date);
      const logged = entries.some(record => record.day === key && !record.pending);
      return <button key={key} data-date={key}
        aria-pressed={day === key} aria-current={key === today ? 'date' : undefined} disabled={key > today} onClick={() => select(key)}>
        <span>{weekdays[date.getDay()]}</span><strong>{date.getDate()}
          {day === key && <svg className="date-ring" viewBox="0 0 46 38" aria-hidden="true">
            <path d="M35 5C16 -1 0 12 4 25C9 42 44 36 43 18C42 7 30 4 21 6" />
          </svg>}
        </strong>
        <span className={'record-mark' + (logged ? ' filled' : '')} />
        <span className="sr-only">{date.toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-GB', { month:'long', year:'numeric' })}
          {logged && tr(' · Entries logged', ' · 有记录')}</span>
      </button>;
    })}
  </div>;
});

function DayValue({ value, unit, label, open }) {
  const shown = value.known ? value.value : null;
  return <button className="day-value" onClick={open}>
    <span>{label}</span>
    <span className="value-line"><strong>{number(shown)}{value.known > 0 && value.known < value.total && '*'}</strong>
      <small>{unit}</small></span>
  </button>;
}

const Daily = memo(function Daily({ isToday, rows, push, goal, weight }) {
  const showNutrition = () => push({ type: 'nutrition' });
  const openWater = () => push({ type: 'water' });
  const { lang, tr } = useI18n();
  const summary = summarize(rows);
  const suggestion = dailyAdvice(summary, weight, goal, lang, { specificOnly: true })[0];
  const hasPartial = ['kcal', 'protein', 'fluid'].some(key => summary[key].known > 0 && summary[key].known < summary[key].total);
  return <section className="day-summary">
    <div className="row summary-head">
      <h2>{isToday ? tr('Today so far', '今日摄入') : tr('Daily totals', '当日摄入')}</h2>
      <button className="text nutrition-title" onClick={showNutrition}>{tr('Nutrition', '营养详情')}<ChevronRight size={15} /></button>
    </div>
    <div className="day-values">
      <DayValue value={summary.kcal} label={tr('Calories', '热量')} unit={nutrientUnit('kcal', lang)} open={showNutrition} />
      <DayValue value={summary.protein} label={tr('Protein', '蛋白质')} unit="g" open={showNutrition} />
      <DayValue value={summary.fluid} label={tr('Fluids', '饮水')} unit="mL" open={openWater} />
    </div>
    {hasPartial && <Meta>{tr('* Only known values are included.', '* 只合计了有数据的项目。')}</Meta>}
    {goal > 0 && <button className="day-water row" onClick={openWater}>
      <Droplet size={16} /><progress aria-label={tr('Water progress', '饮水进度')} value={summary.fluid.value ?? 0} max={goal} />
      <span>{tr('Goal ', '目标 ')}{number(goal)} mL</span>
    </button>}
    {suggestion && <button className="day-advice" onClick={showNutrition}>
      <Sparkles size={17} /><span>{suggestion}</span><ChevronRight size={16} />
    </button>}
  </section>;
});

const TimelineList = memo(function TimelineList({ rows, showRecord }) {
  const { lang, tr } = useI18n();
  return <div className="timeline-list">
    {!rows.length && <div className="empty"><p>{tr('Tell Ask AI what you had, or take a photo.', '告诉 Ask AI 吃了什么，或拍下这顿饭。')}</p></div>}
    {rows.map(record => {
      const photo = recordPhotos(record)[0]?.data;
      const total = summarize([record]);
      const items = recordItems(record);
      const summary = record.kind === 'water' ? null : items.length > 1
        ? tr(items.length + ' items', items.length + ' 项') : portionText(items[0]);
      return <button key={record.id} className="entry" onClick={() => showRecord(record)}>
        <span className="entry-mark">{photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : <LogIcon icon={record.kind === 'drink' ? 'drinks' : record.kind === 'supplement' ? 'supplements' : record.kind === 'water' ? 'water' : 'food'} />}</span>
        <span className="entry-text"><span>{record.name}</span><small>{summary && summary + ' · '}<time>{time(record)}</time></small></span>
        <span className="entry-value">{record.kind === 'water' ? `${number(total.fluid.value)} mL` : `${total.kcal.known ? number(total.kcal.value) + (total.kcal.known < total.kcal.total ? '*' : '') : '—'} ${nutrientUnit('kcal', lang)}`}</span>
        <ChevronRight size={16} />
      </button>;
    })}
  </div>;
});

function Caffeine({ rows, day, close, ask, open, localOnly }) {
  const { tr } = useI18n();
  const total = summarize(rows);
  const byCaffeine = rows.flatMap(record => recordItems(record).map(item => ({ record, name: item.name, amount: intake(item).caffeine })))
    .filter(item => item.amount != null && item.amount > 0);
  return <section className="screen">
    <Top title={tr('Caffeine', '咖啡因')} back={close} />
    <div className="row"><h2>{day}</h2><small>{tr('Caffeine from logged items', '已记咖啡因')}</small></div>
    <div className="energy-figure"><strong>{number(total.caffeine.known ? total.caffeine.value : null)}</strong><span>mg</span></div>
    <div>{byCaffeine.map(({name, record, amount}, i) => <button type="button" className="caffeine-entry row" key={i} onClick={() => open(record)}>
      <span>{name}<small>{time(record)}</small></span><span>{number(amount)} mg<ChevronRight size={16} /></span></button>)}</div>
    {total.caffeine.known < total.caffeine.total && <Meta>{tr('Items without caffeine data are excluded.', '未填写咖啡因的项目没有计入。')}</Meta>}
      <Meta>{tr('The U.S. FDA cites 400 mg/day as a general reference for most healthy adults. Sensitivity, medications, and health conditions vary by person.', '美国 FDA 给多数健康成年人的一般参考值是一天 400 mg。个体敏感度、药物和健康状况会影响适用范围。')}</Meta>
      <a href="https://www.fda.gov/consumers/consumer-updates/spilling-beans-how-much-caffeine-too-much" target="_blank" rel="noreferrer">{tr('FDA caffeine overview', 'FDA 咖啡因说明')}</a>
    <AskEntry onClick={ask}>{localOnly ? tr('Check a day’s caffeine or water.', '查当天的咖啡因或饮水量。')
      : tr('Ask what to drink next.', '问问下一杯怎么选。')}</AskEntry>
  </section>;
}

function FoodSources({ open, ask }) {
  const { tr } = useI18n();
  return <>
    <AskEntry onClick={ask}>{tr('Describe a meal or ask about it.', '说说吃了什么，或问问这餐的营养。')}</AskEntry>
    <div className="entry-methods">
      <button type="button" onClick={() => open('capture', 'food')}><Camera />{tr('Take photo', '拍食物')}</button>
      <button type="button" onClick={() => open('label', 'food')}><ScanLine />{tr('Scan label', '拍营养表')}</button>
      <button type="button" onClick={() => open('evidence', 'both')}><Image />{tr('Photo or order', '相册与订单')}</button>
    </div>
  </>;
}

function PendingList({ entries, day, open }) {
  const { lang, tr } = useI18n();
  if (!entries.length) return null;
  const row = record => <button key={record.id} className="pending-row" onClick={() => open(record)}>
    <span>{record.name}</span>
    <time dateTime={record.day}>{record.day === day ? time(record) : dayLabel(record.day,lang,true)}</time>
    <ChevronRight size={18} />
  </button>;
  return <section className="pending-strip">
    <h2>{tr('Pending drinks', '待确认饮品')}</h2>
    {entries.slice(0, 2).map(row)}
    {entries.length > 2 && <Disclosure title={tr('More pending drinks', '更多待确认饮品') + ' · ' + (entries.length - 2)}>
      {entries.slice(2).map(row)}
    </Disclosure>}
  </section>;
}

function DraftList({ drafts, resume, discard }) {
  const { lang, tr } = useI18n();
  function row({ data, savedAt, ...entry }) {
    const name = data.title || data.selection?.name || data.items?.[0]?.name || data.filter || data.note ||
      (entry.kind === 'drink' ? tr('Drink', '饮品') : tr('Food', '食物'));
    const label = data.stage === 'result' ? tr('Resume unsaved estimate', '继续未保存的估算')
      : data.stage === 'manual' || data.stage === 'evidence' ? tr('Resume draft', '继续编辑草稿')
        : tr('Resume draft capture', '继续上次拍摄');
    return <div className="draft-line" key={entry.id}>
      <button className="text" onClick={() => resume({ ...entry, draft: data })}>
        {data.photos?.length ? <Camera size={17} /> : <PencilLine size={17} />}{label}
      </button>
      <small>{entry.day && entry.day !== localDay() && dayLabel(entry.day, lang) + ' · '}{name}</small>
      <button className="text" aria-label={tr('Delete draft', '删除草稿') + ' ' + name} onClick={() => {
        if (window.confirm(tr('Delete this draft?', '删除这份草稿？'))) discard(entry);
      }}><Trash2 size={16}/></button>
    </div>;
  }
  if (!drafts.length) return null;
  return <section className="local-drafts">
    {row(drafts[0])}
    {drafts.length > 1 && <Disclosure title={tr('More drafts', '其他草稿') + ' · ' + (drafts.length - 1)}>
      {drafts.slice(1).map(row)}
    </Disclosure>}
  </section>;
}

export function Journal({ account, signOut, offline }) {
  const { lang, toggleLang, tr } = useI18n();
  const params = new URLSearchParams(location.search);
  const requestedDay = params.get('day');
  const initialPending = useRef(params.get('drink'));
  const today = useLocalToday();
  const [recovered] = useState(() => readReview(account, today));
  const priorDay = useRef(today);
  const [day, setDay] = useState(() => journalDate(requestedDay) ? requestedDay : recovered?.viewDay ?? today);
  const [localReady, setLocalReady] = useState(false);
  const [records, setRecords] = useState([]);
  const [settings, setSettings] = useState({});
  const [drafts, setDrafts] = useState([]);
  // Never sync unfinished confirmation steps as messages or journal entries.
  const [askDrafts, setAskDrafts] = useState(() => recovered
    ? { [recovered.viewDay + '/day']: { preview:recovered.preview, previewQueue:recovered.previewQueue, stepMeta:recovered.stepMeta } } : {});
  const homeKey = day + '/day';
  const homeDraft = askDrafts[homeKey];
  const [pages, setPages] = useState([]);
  useReviewRecovery(account, day, !pages.some(page => page.draftKey === homeKey),
    homeDraft?.preview, homeDraft?.previewQueue, homeDraft?.stepMeta?.current);
  useEffect(() => {
    if (priorDay.current === today) return;
    const wasToday = day === priorDay.current;
    priorDay.current = today;
    if (wasToday && !pages.length && !homeDraft) selectDate(today);
  }, [today, day, pages.length, homeDraft]);
  const rememberPosition = useJournalNavigation(pages);
  const [config, setConfig] = useState(null);
  const [notice, setNotice] = useState('');
  const [install, setInstall] = useState(null);
  const [syncState, setSyncState] = useState('idle');
  const appUpdate = useAppUpdate(canSwitch({ pages, askDrafts, localReady, syncState, offline }));
  const syncing = useRef(null);
  const syncAgain = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      syncing.current?.abort();
      syncing.current = null;
    };
  }, []);
  const lastSyncedAt = useRef(0);
  const push = useCallback(page => {
    rememberPosition(page.type);
    setNotice('');
    if (page.type === 'settings' && !offline) api('/config').then(setConfig).catch(() => {});
    const next = { ...page, key: crypto.randomUUID() };
    setPages(current => [...current, next]);
  }, [offline, rememberPosition]);
  const close = useCallback(() => setPages(current => current.slice(0, -1)), []);
  const accountRecords = useRef(records);
  const normalizeEntries = useCallback(entries => entries.map(entry => ({
    ...entry, items: recordItems(entry).map((item, i) => ({ ...item, id: item.id ?? `${entry.id}-${i}` })),
  })), []);
  // Another tab can update IndexedDB while an editor is open. Keep the user's
  // inputs on screen, then read the actual entries when leaving that screen.
  const refreshOnLeave = useRef(false);
  useEffect(() => {
    if (!refreshOnLeave.current) return;
    const before = accountRecords.current;
    let active = true;
    recordsFor(account).then(entries => {
      if (!active || accountRecords.current !== before) return;
      refreshOnLeave.current = false;
      accountRecords.current = normalizeEntries(entries);
      setRecords(accountRecords.current);
    }).catch(() => {
      if (active) setNotice(tr('Could not refresh the journal. Try again.', '日记未能刷新，请重试。'));
    });
    return () => { active = false; };
  }, [account, normalizeEntries, pages, tr]);
  const runSync = useCallback(async () => {
    if (offline || !mounted.current) return;
    if (syncing.current) {
      syncAgain.current = true;
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    syncing.current = controller;
    setSyncState('syncing');
    try {
      let merged;
      do {
        syncAgain.current = false;
        merged = await syncAccount(account, { apiFetch:(path,options) => api(path, { ...options, signal }) });
        if (signal.aborted) return;
      } while (syncAgain.current);
      const restored = normalizeEntries(merged.records);
      accountRecords.current = restored;
      setRecords(restored);
      setSettings(withShortcutIds(merged.settings) ?? {});
      lastSyncedAt.current = Date.now();
      setSyncState('synced');
    } catch {
      if (!signal.aborted) setSyncState('error');
    } finally {
      if (syncing.current === controller) syncing.current = null;
    }
  }, [account, normalizeEntries, offline]);
  const rows = useMemo(() => records.filter(record => record.day === day).sort(newestMealFirst), [records, day]);
  const confirmed = useMemo(() => rows.filter(record => !record.pending), [rows]);
  const dateTitle = useMemo(() => dayLabel(day, lang), [day, lang]);
  const signedConfig = offline ? {} : config ?? { loading: true };
  const localOnly = !signedConfig.questions && !signedConfig.loading;
  const skills = [...builtInSkills, ...(settings.skills ?? [])];

  useEffect(() => {
    let live = true;
    if (location.search) window.history.replaceState(window.history.state, '', '/');
    Promise.all([recordsFor(account), getLocal(account, 'settings'), draftsFor(account)]).then(([entries, profile, pendingDrafts]) => {
      if (!live) return;
      const restored = normalizeEntries(entries);
      accountRecords.current = restored;
      if (recovered) {
        const remaining = unsavedReview(recovered,restored);
        setAskDrafts(remaining ? { [recovered.viewDay + '/day']:remaining } : {});
      }
      setRecords(restored); setSettings(withShortcutIds(profile) ?? {}); setDrafts(pendingDrafts);
    }).catch(() => { if (live) setNotice(tr('Could not open the local journal.', '无法打开本机日记。')); })
      .finally(() => { if (live) setLocalReady(true); });
    const capture = event => { event.preventDefault(); setInstall(event); };
    window.addEventListener('beforeinstallprompt', capture);
    return () => { live = false; window.removeEventListener('beforeinstallprompt', capture); };
  }, [account]);
  useEffect(() => {
    if (!offline) api('/config').then(setConfig).catch(() => setConfig({}));
  }, [offline]);
  useEffect(() => {
    if (localReady && !offline) void runSync();
  }, [localReady, offline, runSync]);
  // A reminder may refer to an entry logged on another device. Wait for
  // initial sync before declaring it missing. Never displace an open editor.
  useEffect(() => {
    if (!localReady || !initialPending.current) return;
    const next = records.find(row => row.id === initialPending.current);
    if (!next && !offline && ['idle', 'syncing'].includes(syncState)) return;
    initialPending.current = null;
    if (next && !pages.length) {
      if (journalDate(next.day)) setDay(next.day);
      push({ type: next.pending ? 'pending' : 'details', id: next.id });
    } else if (!next) {
      setNotice(offline || syncState === 'error'
        ? tr('Drink not found on this device. Reconnect to sync.', '本机没有这杯饮品，联网同步后可以再查看。')
        : tr('This drink is no longer in the journal.', '日记里已没有这杯饮品。'));
    }
  }, [localReady, records, syncState, offline, pages, push, tr]);
  useEffect(() => {
    function onVisible() {
      if (localReady && document.visibilityState === 'visible' && !offline && Date.now() - lastSyncedAt.current > 15_000) {
        void runSync();
      }
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [localReady, offline, runSync]);

  function clearDraft(id) {
    setDrafts(list => list.filter(item => item.id !== id));
    rememberAsk('preview/' + id, {});
  }
  function uploadSetting(key, value, updatedAt) {
    if (offline) return;
    void pushSetting(key,value,updatedAt).then(refresh=>{
      if (refresh) return runSync();
    }).catch(()=>setSyncState('error'));
  }
  function applySetting({ value, updatedAt }) {
    setSettings(value);
    uploadSetting('settings', value, updatedAt);
  }
  async function changeSettings(next, draftId) {
    const result = await saveLocalSetting(account, 'settings', stored => {
      const current = withShortcutIds(stored) ?? settings;
      const patch = typeof next === 'function' ? next(current)
        : Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== settings[key]));
      return { ...current, ...patch };
    }, draftId);
    if (draftId) clearDraft(draftId);
    applySetting(result);
  }
  async function updateSkill(before, next) {
    const id = (before ?? next).id;
    await changeSettings(current => {
      const list = current.skills ?? [];
      const live = list.find(item => item.id === id);
      if (JSON.stringify(live) !== JSON.stringify(before)) {
        throw new Error(tr('This skill changed. Reopen the library to review it.', '技能有变动，请重新打开技能库核对。'));
      }
      const others = list.filter(item => item.id !== id);
      return { skills: next ? [...others, next] : others };
    });
  }
  async function saveRecipe(kind, recipe, expected) {
    const next = await editJournal(account, async journal => {
      const latest = withShortcutIds(await journal.get('settings')) ?? settings;
      if (expected && JSON.stringify(recipesFor(latest,kind).find(r => r.id === expected.id)) !== JSON.stringify(expected)) {
        throw new Error(tr('This recipe changed. Reopen it to review the latest version.', '配方有变动，请重新打开后核对。'));
      }
      const next = putRecipe(latest, kind, recipe);
      journal.set('settings', next);
      return next;
    });
    setSettings(next);
    const saved = next.supplements[0];
    uploadSetting('recipe-' + saved.id, saved, saved.updatedAt);
    return saved;
  }
  async function changeDraft(next, entry) {
    const payload = next && { ...entry, day: entry.day ?? day, data: next, savedAt: Date.now() };
    await editJournal(account, journal => replaceDraft(journal, entry.id, payload));
    if (!payload) rememberAsk('preview/' + entry.id, {});
    setDrafts(list => [...(payload ? [payload] : []), ...list.filter(item => item.id !== entry.id)]);
  }
  function showSavedRecipe(saved) {
    setPages(current => current.map(p => p.type === 'sports' && p.kind === saved.kind
      ? { ...p, savedRecipeId: saved.id, savedAt: saved.updatedAt } : p));
  }
  async function persist(record, expected, draftId, shortcut) {
    const profile = shortcut && (stored => {
      const current = withShortcutIds(stored) ?? settings;
      return shortcut.kind === 'drink'
        ? withDrink(current, shortcut)
        : putRecipe(current, shortcut.kind, shortcut);
    });
    const result = await commitEntry(account, {
      ...record, day: record.day ?? day, revision: record.revision ?? crypto.randomUUID(),
    }, { expected, draftId, profile });
    if (!result) {
      refreshOnLeave.current = true;
      throw new Error(tr('The entry changed. Reopen it before saving.', '这条记录有变动，请重新打开后核对。'));
    }
    const { entry:next, setting } = result;
    if (setting) {
      applySetting(setting);
      if (shortcut.kind !== 'drink') {
        const saved = setting.value.supplements[0];
        showSavedRecipe(saved);
        uploadSetting('recipe-' + saved.id, saved, saved.updatedAt);
      }
    }
    if (draftId) clearDraft(draftId);
    if (expected?.pending && !next.pending && next.day !== day) {
      setNotice(tr(`Logged ${next.name} on ${next.day}.`, `已将「${next.name}」记入 ${next.day}。`));
    }
    accountRecords.current = [...accountRecords.current.filter(value => value.id !== next.id), next];
    setRecords(accountRecords.current);
    if (!offline) void pushRecord(next).then(refresh => {
      if (refresh && accountRecords.current.some(row => row.id === next.id && row.updatedAt === next.updatedAt)) {
        return runSync();
      }
    }).catch(() => setSyncState('error'));
    return next;
  }
  async function forget(record, confirm = true) {
    if (confirm && !window.confirm(record.pending ? tr('Delete this pending drink?', '删除这条待确认饮品？') : tr('Delete this entry?', '删除这笔记录？'))) return false;
    let deletedAt;
    try { deletedAt = await deleteEntry(account, record); }
    catch { throw new Error(tr('Could not delete entry. Try again.', '记录未删除，请重试。')); }
    if (!deletedAt) {
      refreshOnLeave.current = true;
      throw new Error(tr('The entry changed. Reopen it before deleting.', '这条记录有变动，请重新打开后核对。'));
    }
    accountRecords.current = accountRecords.current.filter(value => value.id !== record.id);
    setRecords(accountRecords.current);
    if (!offline) void pushDelete(record.id, deletedAt).then(async refresh=>{
      if (refresh) {
        await runSync();
        if (accountRecords.current.some(row=>row.id===record.id)) {
          setNotice(tr('Another device edited this entry. The newer version was kept.', '另一台设备更新了这条记录，已保留较新的版本。'));
        }
      } else if (record.pending && signedConfig.pushKey) await cancelPush(record);
    }).catch(() => setSyncState('error'));
    return true;
  }
  async function water(volume, note = '') {
    const id = crypto.randomUUID();
    const item = waterItem(volume, lang);
    return persist({ id, kind: 'water', revision: crypto.randomUUID(), name: item.name, day, created: entryTime(day), note, items: [item] });
  }
  async function undoLog(row) {
    if (!await forget(row, false)) throw new Error(tr('Couldn’t undo this entry. Check the journal.', '撤销失败，请核对日记。'));
  }
  const selectDate = useCallback(value => { if (journalDate(value)) { setDay(value); setNotice(''); } }, []);
  function editor(path, kind, extras = {}) {
    push({ type: 'editor', entry: { path, kind, id: crypto.randomUUID(), day, ...extras } });
  }
  function openHomeEntry(type) {
    const previous = pages.at(-2);
    if ((type === 'water' && previous?.type === 'water') ||
        (type === 'drinks' && previous?.entry?.path === 'manual' && previous.entry.kind === 'drink')) {
      close();
      return;
    }
    if (type === 'food' || type === 'drinks') editor('manual', type === 'food' ? 'food' : 'drink');
    else push({ type });
  }
  function openSupplement(kind, preferredId) {
    push({ type: 'sports', kind, savedRecipeId: preferredId });
  }
  const showRecord = useCallback(record => {
    push({ type: record.pending ? 'pending' : record.kind === 'water' ? 'water-edit' : 'details', id: record.id });
  }, [push]);
  async function schedule(record, subscriptionPromise) {
    const subscription = await (subscriptionPromise ?? notificationSubscription(signedConfig.pushKey));
    const result = await api(`/reminders/${record.id}`, { method: 'PUT', body: { date: record.day, subscription } });
    const current = accountRecords.current.find(value => value.id === record.id);
    if (!current?.pending) { await cancelPush(record); return; }
    await persist({ ...current, remindAt: result.due }, current);
  }
  async function cancelPush(record) {
    await api(`/reminders/${record.id}`, { method: 'DELETE' });
  }
  function askFrom(view, { question = '', template = '', topic } = {}) {
    const draftKey = day + '/' + (topic ?? view);
    push({ type: 'ask', view, initialQuestion: question, template: localOnly ? '' : template, draftKey, day });
  }
  function askAbout(record, skill) {
    const draftKey = !skill ? 'entry/' + record.id : undefined;
    push({ type: 'ask', id: record.id, skill, draftKey });
  }
  function rememberAsk(key, value) {
    setAskDrafts(all => {
      if (!all[key] && !value.text && !value.preview) return all;
      const next = { ...all };
      if (value.text || value.preview) next[key] = value;
      else delete next[key];
      return next;
    });
  }
  async function logItems(items, entryDay = day, shortcut, period, sourceTurn) {
    const copies = items.map(item => ({ ...item, id: crypto.randomUUID() }));
    // Replayed reviews share a step ID. Devices answering the same question
    // share a prompt ID. Deliberately repeating a meal gets a new ID.
    const id = typeof sourceTurn === 'string' && /^[a-f0-9-]{36}$/i.test(sourceTurn)
      ? 'ask-' + sourceTurn : crypto.randomUUID();
    return persist({ id, items: copies, day: entryDay, created: entryTime(entryDay),
      kind: items.length === 1 ? items[0].kind : 'both',
      name: mealName(items, { lang }), ...(period && {period}) }, undefined, undefined, shortcut);
  }
  function logDrink(tag) { return logItems([drinkPreset(tag)]); }
  async function editItem(before, items) {
    const latest = accountRecords.current.find(row => row.id === before.id);
    const next = sameRecordVersion(latest, before) && applyUpdates(latest, Array.isArray(items) ? items : [items]);
    if (!next) throw new Error(tr('The entry changed. Check it again before saving.', '这条记录有变动，请重新核对后保存。'));
    return persist(next, latest);
  }
  function withDrink(current, item) {
    const tag = drinkPreset(item);
    if (item.kind !== 'drink' || !readyRecipe(tag)) throw new Error(tr('Check drink volume and calories.', '请核对饮品容量和热量。'));
    const previous = current.tags?.find(t => t.name === tag.name && t.served === tag.served);
    if (previous?.id) tag.id = previous.id;
    return { ...current,
      tags: [tag, ...(current.tags ?? []).filter(t => t.name !== tag.name || t.served !== tag.served)],
    };
  }
  async function remember(item, draftId) {
    await changeSettings(current => withDrink(current, item), draftId);
  }
  function editShortcut(tag, report) {
    editor('manual', 'drink', { asPreset: true, tag, report });
  }
  const addShortcut = report => editShortcut(null, report);
  async function updateShortcut(original, next) {
    await changeSettings(current => {
      const tags = current.tags ?? [];
      const live = tags.find(tag => tag.id === original.id);
      if (!live || JSON.stringify(live) !== JSON.stringify(original)) {
        throw new Error(tr('This drink changed. Reopen it to check the latest values.', '常用饮品有变动，请重新打开后核对。'));
      }
      if (next && tags.some(t => t.id !== original.id && t.name === next.name && t.served === next.served)) {
        throw new Error(tr('A drink with that name and cup size already exists.', '已有同名同容量的常用饮品。请修改名称或容量。'));
      }
      return { tags: next ? tags.map(t => t.id === original.id ? { ...next, id: original.id } : t)
        : tags.filter(t => t.id !== original.id) };
    });
  }
  async function installApp() {
    if (!install) return false;
    try { await install.prompt(); return true; }
    finally { setInstall(null); }
  }

  const isPastDay = day !== today;
  const pendingDrinks = useMemo(() => records.filter(row => row.pending && (row.day === day || !isPastDay && row.day < day))
    .sort((a,b) => b.created - a.created), [records, day, isPastDay]);

  return <main className="journal" aria-busy={!localReady}>
    <AskPassage />
    <div className="journal-home" hidden={pages.length > 0}>
      <div className="row brand">
        <h1 tabIndex={-1}><strong>FitTwin</strong><span>{tr('Food Journal', '饮食日志')}</span></h1>
        <div className="row brand-actions">
          <button className="text" type="button" onClick={toggleLang} aria-label={tr('中文 · Switch to Chinese', 'EN · 切换到英文')}>{lang === 'en' ? '中文' : 'EN'}</button>
          <button className="icon" type="button" aria-label={tr('Settings', '设置')} onClick={() => push({ type:'settings' })}><Settings size={20} strokeWidth={1.6} /></button>
        </div>
      </div>
      <div className="journal-tools">
        <header>
          <div className="journal-date">
            <label className="date-chip"><CalendarDays size={18} /><span>{dateTitle}</span><ChevronDown size={15} />
              <input type="date" aria-label={tr('Select date', '选择日期')} value={day} max={today} onChange={e => selectDate(e.target.value)} />
            </label>
            <img src={plate} alt="" />
          </div>
          <Week day={day} today={today} entries={records} select={selectDate} />
          {offline && <Meta>{tr('Offline · manual logging and local entries are available.', '离线 · 手记和本机资料可以使用。')}</Meta>}
          {!offline && syncState === 'error' && <div className="row sync-status" role="status">
            <Meta>{tr('Cloud sync is incomplete.', '云端同步未完成。')}</Meta>
            <button className="text" type="button" onClick={runSync}>{tr('Retry sync', '重新同步')}</button>
          </div>}
        </header>
        <QuickEntry ask={question => askFrom('day', { question })} localOnly={localOnly}
          text={homeDraft?.text ?? ''} setText={text => rememberAsk(homeKey, { ...homeDraft, text })}
          pendingReview={homeDraft?.preview?.items?.map(item => item.name).join(lang === 'zh' ? '、' : ', ')}
          open={openHomeEntry} capture={() => editor('capture', 'both')}
          past={isPastDay ? dateTitle : null} backToday={() => selectDate(localDay())} />
      </div>
      <div className="day-view" key={day}>
        {notice && <p role="status" className="feedback">{notice}</p>}
        <PendingList entries={pendingDrinks} day={day} open={showRecord} />
        <DraftList drafts={drafts} resume={entry => {
          selectDate(entry.day); editor(entry.path, entry.kind, entry);
        }} discard={entry => changeDraft(null, entry).catch(() => setNotice(tr('Could not delete draft.', '草稿未删除。')))} />
        <Daily rows={confirmed} isToday={!isPastDay} push={push} goal={settings.waterGoal} weight={settings.weight} />
        <section className="timeline">
          <QuickRepeat settings={settings} records={records} save={items => logItems(items, day)} undo={undoLog}>
            <h2>{isPastDay ? tr('Entries', '当天记录') : tr("Today's entries", '今天的记录')}
              <small>{confirmed.length}{tr('', ' 笔')}</small>
            </h2>
          </QuickRepeat>
          <TimelineList rows={confirmed} showRecord={showRecord} />
        </section>
      </div>
    </div>
    {pages.map((page, index) => {
      const record = records.find(value => value.id === page.id);
      let screen;
      if (page.type === 'supplements') {
        screen = <SupplementShelf day={day} back={close} settings={settings} open={openSupplement} localOnly={localOnly}
          ask={() => askFrom('day', { topic:'new-recipe', template:tr('Create a supplement shortcut for ', '帮我创建补剂标签，') })} />;
      } else if (page.type === 'drink-library') {
        screen = <DrinkLibrary tags={settings.tags ?? []} edit={editShortcut} add={addShortcut} back={close} />;
      } else if (page.type === 'editor') {
        const { entry } = page;
        const drinkSources = entry.path === 'manual' && entry.kind === 'drink' && !entry.asPreset && !entry.onResolved;
        screen = <RecordEditor entry={entry} day={entry.day} config={signedConfig} tags={settings.tags ?? []} onClose={close}
          sources={drinkSources ? <DrinkSources localOnly={localOnly} open={editor} water={() => openHomeEntry('water')} ask={() => askFrom('drink')} />
            : entry.path === 'manual' && entry.kind === 'food' && !entry.onResolved && <FoodSources open={editor} ask={() => askFrom('food')} />}
          shortcuts={drinkSources && <DrinkShortcuts tags={settings.tags} log={logDrink} records={records} undo={undoLog}
            onManage={() => push({ type: 'drink-library' })} onAdd={addShortcut} />}
          onSearch={!entry.onResolved && (query => askFrom(entry.kind, { question: tr('Log ', '帮我记 ') + query }))}
          more={drinkSources && <button className="supplement-route" onClick={() => push({ type: 'supplements' })}>
            <LogIcon icon="supplements" />{tr('Training supplements', '训练补剂')}<ChevronRight size={17} /></button>}
          onSavePreset={async item => {
            if (entry.tag) await updateShortcut(entry.tag, item);
            else await remember(item, entry.id);
            const message = !item ? tr(`Removed ${entry.tag.name}.`, `已移除「${entry.tag.name}」。`)
              : entry.tag ? tr(`Updated ${item.name}.`, `已更新「${item.name}」。`)
              : tr(`Added ${item.name} to My drinks.`, `已将「${item.name}」存为常用饮品。`);
            if (entry.onResolved) await entry.onResolved(null, message);
            else (entry.report ?? setNotice)(message);
            close();
          }}
          onDraft={value => changeDraft(value, { path: entry.path, kind: entry.kind, id: entry.id, day: entry.day, asPreset: entry.asPreset })}
          onSave={async next => {
            const permission = next.pending && signedConfig.pushKey ? notificationSubscription(signedConfig.pushKey).then(value => ({ value }), error => ({ error })) : null;
            const saved = await persist(next, entry.record, entry.id);
            if (entry.onResolved) await entry.onResolved(saved);
            if (entry.record || entry.onResolved) close();
            else setPages([]);
            if (!next.pending) return;
            if (!permission) {
              setNotice(tr('Saved to Pending drinks. Push notifications are off.', '已加入待确认饮品。通知推送暂未开启。'));
              return;
            }
            const pending = () => accountRecords.current.some(row => row.id === next.id && row.pending);
            const result = await permission;
            if (!pending()) return;
            try {
              if (result.error) throw result.error;
              await schedule(next, Promise.resolve(result.value));
            } catch {
              if (pending()) setNotice(tr('Could not schedule reminder. You can still confirm the drink in your journal.', '这条提醒未能设置。你仍可在餐记确认饮用量。'));
            }
          }}
          onAsk={(preview, apply) => push({ type: 'ask', preview, apply, draftKey:'preview/' + entry.id })}
        />;
      } else if (page.type === 'pending' && record?.pending) {
        screen = <PendingDrink key={record.revision ?? record.updatedAt} record={record} close={close} reminders={!!signedConfig.pushKey}
          ask={() => askAbout(record)}
          confirm={async next => { await persist(next, record); if (record.remindAt) await cancelPush(record).catch(() => {}); close(); }}
          postpone={async () => { await schedule(record); close(); }}
          cancel={async () => { await cancelPush(record); await persist({ ...record, remindAt: null }, record); }}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if ((page.type === 'details' || page.type === 'pending') && record) {
        screen = <EntryDetails record={record} close={close} skills={skills} questions={!!signedConfig.questions} onEdit={editItem} ai={signedConfig.ai}
          edit={() => editor('edit', record.kind === 'drink' ? 'drink' : 'food', { record, day: record.day })}
          ask={skill => askAbout(record, skill)}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if (page.type === 'ask' && (page.view || page.preview || record)) {
        const entryDay = record?.day ?? page.preview?.day ?? page.day ?? day;
        const dayRowsForAsk = entryDay===day ? rows : records.filter(value => value.day === entryDay).sort(newestMealFirst);
        const resume = askDrafts[page.draftKey];
        const basis = record ?? page.preview;
        const changed = basis && resume && (basis.revision !== resume.revision || basis.updatedAt !== resume.updatedAt);
        screen = <Conversation initial={record ?? page.preview} draft={!!page.preview}
          config={signedConfig} account={account} view={page.view ?? 'meal'} day={entryDay} todayDay={today}
          rows={dayRowsForAsk} allRecords={records} settings={settings}
          initialQuestion={page.initialQuestion} recoverable={page.draftKey === homeKey}
          resume={changed ? { text:resume.text || resume.preview?.question, stale:!!resume.preview } : resume}
          template={page.template} offline={offline} syncedAt={lastSyncedAt.current} onRefresh={runSync} onSyncError={() => setSyncState('error')}
          onLeave={page.draftKey ? value => rememberAsk(page.draftKey, value) : undefined}
          onOpenEntry={showRecord}
          skill={page.skill} back={close} onLog={(items, target = entryDay, shortcut, period, sourceTurn) => logItems(items, target, shortcut, period, sourceTurn)} onPreset={remember} onEdit={editItem}
          onDeleteEntry={async target => {
            if (page.preview || !target?.id || !(await forget(target, false))) {
              throw new Error(tr('Could not delete this entry.', '这条记录未删除。'));
            }
            if (page.id === target.id) setPages(current => current.slice(0, -2));
          }}
          onReplaceRow={async (before, next) => {
            const current = accountRecords.current.find(r => r.id === before.id);
            if (!sameRecordVersion(current,before)) throw new Error(tr('Review the changed entry first.', '记录有变动，请重新核对。'));
            return persist(next, before);
          }}
          onSaveSupplementPreset={async (kind, recipe) => {
            const saved = await saveRecipe(kind, recipe);
            showSavedRecipe(saved);
          }}
          onManualLog={({ kind, day, question }, onResolved) => editor('manual', kind, { day, request:question, onResolved })}
          onOpenCapture={(path, presetName, asPreset, targetDay, onResolved) => editor(path, 'drink', {
            asPreset, day: targetDay, onResolved,
            prefill: presetName ? path === 'manual'
              ? { selection: { ...blankItem('drink'), name: presetName } }
              : { note: presetName, title: presetName } : undefined,
          })}
          save={page.apply ?? persist} onConfirmPending={async (next, shouldClose = true, before = record, shortcut) => {
            const saved = await persist({ ...next, pending: false, remindAt: null }, before, undefined, shortcut);
            if (before.remindAt) await cancelPush(before).catch(() => {});
            if (shouldClose) setPages(current => current.slice(0, -2));
            return saved;
          }}
          onNutrition={page.view === 'day' ? leave => {
            if (pages.at(-2)?.type === 'nutrition') leave();
            else push({ type: 'nutrition' });
          } : undefined} />;
      } else if (page.type === 'nutrition') {
        screen = <DailyOverview day={day} rows={confirmed} settings={settings} close={close} localOnly={localOnly}
          ask={() => pages.at(-2)?.view === 'day' ? close() : askFrom('day')}
          onCaffeine={() => push({ type: 'caffeine' })} onWater={() => openHomeEntry('water')} />;
      } else if (page.type === 'caffeine') {
        screen = <Caffeine rows={confirmed} day={day} close={close} open={showRecord} localOnly={localOnly}
          ask={() => askFrom('drink', { topic:'caffeine', template:tr('Given my caffeine intake, what could I drink next?', '按我这一天的咖啡因摄入，下一杯喝什么好？') })} />;
      } else if (page.type === 'water') {
        screen = <WaterLog day={day} records={rows} settings={settings} config={signedConfig} back={close} onAdd={water}
          onUndo={undoLog}
          onSettings={changeSettings} onEdit={showRecord} onDrink={() => openHomeEntry('drinks')}
          ask={() => askFrom('water')}>
          <DrinkShortcuts tags={settings.tags} log={logDrink} records={records} undo={undoLog} />
        </WaterLog>;
      } else if (page.type === 'water-edit' && record) {
        screen = <WaterEdit key={record.revision} record={record} close={close} ask={() => askAbout(record)} save={async next => { await persist(next, record); close(); }}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if (page.type === 'sports') {
        screen = <Supplement day={day} key={page.savedAt} preferredId={page.savedRecipeId} config={signedConfig} ask={() => askFrom(page.kind)} kind={page.kind} recipes={recipesFor(settings, page.kind)} back={close}
          remember={(value, expected) => saveRecipe(page.kind, value, expected)}
          save={async item => {
            await logItems([item]);
            setPages([]);
          }} />;
      } else if (page.type === 'skills') {
        screen = <Skills custom={settings.skills ?? []} close={close} save={updateSkill} />;
      } else if (page.type === 'settings') {
        screen = <JournalSettings appUpdate={appUpdate} account={account} config={signedConfig} close={close} offline={offline}
          syncState={syncState} sync={runSync} install={installApp} signOut={signOut}
          skills={() => push({ type:'skills' })} guide={() => push({ type:'guide' })} />;
      } else if (page.type === 'guide') {
        screen = <section className="screen"><Top title={tr('How to capture photos', '如何拍照识别')} back={close} />
          <img className="guide-img" src={plate} alt={tr('Plate from above', '固定餐盘')} /><Meta>{tr('Capture the whole meal clearly from above.', '从上方把整份拍清楚。')}</Meta>
          <img className="guide-img" src={grip} alt={tr('Phone angle from the side', '用手握住手机')} /><Meta>{tr('For two angles, move the phone to the side while keeping the lens aimed at the same dish.', '双角度时，把手机移到一侧，镜头继续对着同一份食物。')}</Meta>
          <button className="primary" type="button" onClick={() => editor('capture', 'both')}><Camera size={18} />{tr('Take photo', '拍餐食')}</button>
        </section>;
      }
      return <div key={page.key} data-journal-page={page.type} hidden={index !== pages.length - 1}>{screen ?? <section className="screen"><Top title={tr('Entry details', '记录详情')} back={close} /><Meta>{tr('This entry is no longer available.', '这条记录已处理。')}</Meta></section>}</div>;
    })}
  </main>;
}
