import { canSwitch } from './appUpdate.js';
import { useAppUpdate } from './useAppUpdate.js';
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Camera, ChevronDown, ChevronRight, Droplet, PencilLine, Plus, RotateCcw, Settings, Sparkles, Trash2 } from 'lucide-react';
import { api, notificationSubscription } from './api.js';
import { nutrientUnit, useI18n } from './i18n.js';
import { draftsFor, editJournal, entryTime, getLocal, localDay, recordPhotos, recordsFor, replaceDraft, sameRecordVersion } from './local.js';
import { commitEntry, deleteEntry, pushDelete, pushRecord, pushSetting, saveLocalSetting, syncAccount } from './sync.js';
import { intake, recordItems, summarize } from '../shared/nutrition.js';
import { canSaveMealPreset } from '../shared/entry-input.js';
import { putRecipe, recipesFor, readyRecipe } from '../shared/supplements.js';
import { withShortcutIds } from '../shared/setting-sync.js';
import { dailyAdvice } from '../shared/advice.js';
import { EntryDetails } from './EntryDetails.jsx';
import { LogIcon, QuickEntry, QuickRepeat } from './QuickEntry.jsx';
import { MoreSheet } from './MoreSheet.jsx';
import { UsualsLibrary } from './UsualsLibrary.jsx';
import { DailyOverview } from './DailyPlan.jsx';
import { drinkPreset, mealName, mealPreset, waterItem } from '../shared/journal-context.js';
import { applyUpdates } from '../shared/conversation.js';
import { newestMealFirst, validJournalDay } from '../shared/journal-date.js';
import { readReview, unsavedReview, useReviewRecovery } from './reviewRecovery.js';
import { Conversation } from './Conversation.jsx';
import { RecordEditor } from './RecordEditor.jsx';
import { blankItem } from './CatalogPicker.jsx';
import { builtInSkills, DrinkShortcuts, DrinkSources, PendingDrink, Skills, Supplement, SupplementShelf } from './JournalTools.jsx';
import { WaterLog, WaterEdit } from './WaterLog.jsx';
import { useJournalNavigation } from './useJournalNavigation.js';
import { play } from './motion.js';
import { useLogReceipt } from './useLogReceipt.jsx';
import { JournalSettings } from './JournalSettings.jsx';
import { AskPassage } from './AskMark.jsx';
import { HomeNutrientChart } from './HomeNutrientChart.jsx';
import { AskEntry, Disclosure, Meta, number, portionText, time, Top } from './ui.jsx';
import plate from './assets/plate.png';
import grip from './assets/grip.png';

const dayLabel = (day, lang, short = false) => new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-GB', {
  weekday: short ? undefined : 'short', day: 'numeric', month: 'short',
  year: day.slice(0, 4) === localDay().slice(0, 4) ? undefined : 'numeric',
})
  .format(new Date(day + 'T12:00:00'));

// A handwritten line under the date, following the time of day.
function greeting(tr, hour = new Date().getHours()) {
  if (hour >= 5 && hour < 11) return tr('Good morning. Start the page with breakfast.', '早安，从早餐开始写这一页。');
  if (hour >= 11 && hour < 14) return tr('Lunchtime. What is on your plate?', '午饭时间，今天吃点什么？');
  if (hour >= 14 && hour < 18) return tr('Good afternoon. A glass of water, maybe?', '下午好，要不要喝杯水？');
  return tr('Good evening. Time to wrap up today’s page.', '晚上好，给今天收个尾吧。');
}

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
      midnight.setHours(24, 0, 0, 100);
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
  // One shared selection disc glides between days instead of each day redrawing its own state.
  const selected = Math.round((new Date(day + 'T12:00:00') - start) / 86400_000);
  return <div className="week" role="group" aria-label={tr('Seven-day journal', '七天记录')}>
    <span className="week-disc" aria-hidden="true" style={{ '--sel': selected }} />
    {weekdays.map((_, i) => {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      const key = localDay(date);
      const logged = entries.some(record => record.day === key && !record.pending);
      return <button key={key} data-date={key}
        aria-pressed={day === key} aria-current={key === today ? 'date' : undefined} disabled={key > today} onClick={() => select(key)}>
        <span>{weekdays[date.getDay()]}</span><strong>{date.getDate()}</strong>
        <span className={'record-mark' + (logged ? ' filled' : '')} />
        <span className="sr-only">{date.toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-GB', { month: 'long', year: 'numeric' })}
          {logged && tr(' · Entries logged', ' · 有记录')}</span>
      </button>;
    })}
  </div>;
});

const Daily = memo(function Daily({ day, ready, isToday, rows, records, push, settings, onQuickWater, onUndo, onBusyChange }) {
  const showNutrition = () => push({ type: 'nutrition' });
  const openWater = () => push({ type: 'water' });
  const { lang, tr } = useI18n();
  const summary = summarize(rows);
  const { busy, setBusy, setStatus, receipt } = useLogReceipt(records, onUndo);
  useLayoutEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  const suggestion = dailyAdvice(summary, settings.weight, settings.waterGoal, lang, {
    specificOnly: true,
    proteinGoal: settings.proteinGoal,
  })[0];
  const hasPartial = ['kcal', 'protein', 'carbs', 'fat', 'fluid'].some(key => summary[key].known > 0 && summary[key].known < summary[key].total);
  async function addQuickWater() {
    if (!ready || busy || !onQuickWater) return;
    setBusy(true);
    setStatus('');
    try {
      const entry = await onQuickWater(250);
      setStatus(tr('Added 250 mL of water.', '已记 250 mL 白水。'), entry);
    } catch (issue) {
      setStatus(issue.message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="day-summary">
    <div className="day-values">
      <HomeNutrientChart title={isToday ? tr('Today so far', '今日摄入') : tr('Daily totals', '当日摄入')}
        summary={summary} settings={settings} onNutrition={showNutrition} onWater={openWater}
        onQuickWater={onQuickWater ? addQuickWater : undefined} waterBusy={!ready || busy} isToday={isToday} ready={ready} day={day}>
        {receipt}
        {suggestion && <button type="button" className="day-advice" onClick={showNutrition}>
          <Sparkles size={16} aria-hidden="true" /><span>{suggestion}</span><ChevronRight size={16} aria-hidden="true" />
        </button>}
      </HomeNutrientChart>
    </div>
    {hasPartial && <Meta>{tr('* Only known values are included.', '* 只合计了有数据的项目。')}</Meta>}
  </section>;
});

const kindIcon = record => record.kind === 'drink' ? 'drinks' : record.kind === 'supplement' ? 'supplements' : record.kind === 'water' ? 'water' : 'food';

const TimelineList = memo(function TimelineList({ rows, showRecord, freshId, capture }) {
  const { lang, tr } = useI18n();
  if (!rows.length) return <div className="timeline-list" data-empty="">
    <div className="empty">
      <span className="empty-mark" aria-hidden="true"><LogIcon icon="food" size={26} /></span>
      <p>{tr('This page is blank. Snap your plate or tell Ask AI what you had.', '这一页还空着。拍下这一餐，或告诉 Ask AI 吃了什么。')}</p>
      {capture && <button type="button" className="secondary" onClick={capture}><LogIcon icon="capture" size={18} />{tr('Photograph a meal', '拍下这一餐')}</button>}
    </div>
  </div>;
  return <div className="timeline-list">
    {rows.map((record, index) => {
      const photo = recordPhotos(record)[0]?.data;
      const total = summarize([record]);
      const items = recordItems(record);
      const summary = record.kind === 'water' ? null : items.length > 1
        ? tr(items.length + ' items', items.length + ' 项') : portionText(items[0]);
      return <button key={record.id} className="entry" data-kind={record.kind} style={{ '--i': Math.min(index, 8) }}
        data-fresh={freshId === record.id || undefined} data-photo={photo ? '' : undefined}
        onClick={() => showRecord(record)}>
        <span className="entry-mark">{photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : <LogIcon icon={kindIcon(record)} size={record.kind === 'water' ? 18 : 22} />}</span>
        <span className="entry-text"><span>{record.name}</span><small>{summary && summary + ' · '}<time>{time(record)}</time></small></span>
        <span className="entry-value">{record.kind === 'water'
          ? <>{number(total.fluid.value)}<small> mL</small></>
          : <>{total.kcal.known ? number(total.kcal.value) + (total.kcal.known < total.kcal.total ? '*' : '') : '—'}<small> {nutrientUnit('kcal', lang)}</small></>}</span>
        <ChevronRight size={18} className="entry-chevron" aria-hidden="true" />
      </button>;
    })}
  </div>;
});

function Caffeine({ rows, day, close, open, ask, localOnly }) {
  const { tr } = useI18n();
  const total = summarize(rows);
  const byCaffeine = rows.flatMap(record => recordItems(record).map(item => ({ record, name: item.name, amount: intake(item).caffeine })))
    .filter(item => item.amount != null && item.amount > 0);
  return <section className="screen caffeine-page">
    <Top title={tr('Caffeine', '咖啡因')} back={close} />
    <div className="sheet caffeine-hero">
      <small>{day} · {tr('Caffeine from logged items', '已记咖啡因')}</small>
      <div className="energy-figure"><strong>{number(total.caffeine.known ? total.caffeine.value : null)}</strong><span>mg</span></div>
    </div>
    {byCaffeine.length > 0 && <div className="settings-list">{byCaffeine.map(({ name, record, amount }, i) => <button type="button" className="setting caffeine-entry" key={i} onClick={() => open(record)}>
      <span>{name}<small>{time(record)}</small></span><strong>{number(amount)} mg</strong><ChevronRight size={17} /></button>)}</div>}
    {total.caffeine.known < total.caffeine.total && <Meta>{tr('Items without caffeine data are excluded.', '未填写咖啡因的项目没有计入。')}</Meta>}
    <Meta>{tr('The U.S. FDA cites 400 mg/day as a general reference for most healthy adults. Sensitivity, medications, and health conditions vary by person.', '美国 FDA 给多数健康成年人的一般参考值是一天 400 mg。个体敏感度、药物和健康状况会影响适用范围。')}</Meta>
    <a className="text-link" href="https://www.fda.gov/consumers/consumer-updates/spilling-beans-how-much-caffeine-too-much" target="_blank" rel="noreferrer">{tr('FDA caffeine overview', 'FDA 咖啡因说明')}</a>
    <AskEntry onClick={ask}>{localOnly ? tr('Check a day’s caffeine or water.', '查当天的咖啡因或饮水量。')
      : tr('Ask what to drink next.', '问问下一杯怎么选。')}</AskEntry>
  </section>;
}

function PendingList({ entries, day, open }) {
  const { lang, tr } = useI18n();
  if (!entries.length) return null;
  const row = record => <button key={record.id} className="pending-row" onClick={() => open(record)}>
    <span className="pending-mark" aria-hidden="true"><LogIcon icon="drinks" size={20} /></span>
    <span className="pending-name">{record.name}</span>
    <time dateTime={record.day}>{record.day === day ? time(record) : dayLabel(record.day, lang, true)}</time>
    <ChevronRight size={18} className="entry-chevron" />
  </button>;
  return <section className="pending-strip">
    <h2>{tr('Pending drinks', '待确认饮品')}</h2>
    <div className="group-card">
      {entries.slice(0, 2).map(row)}
      {entries.length > 2 && <Disclosure title={tr('More pending drinks', '更多待确认饮品') + ' · ' + (entries.length - 2)}>
        {entries.slice(2).map(row)}
      </Disclosure>}
    </div>
  </section>;
}

function DraftList({ drafts, resume, discard }) {
  const { lang, tr } = useI18n();
  function row({ data, savedAt, ...entry }) {
    const name = data.title || data.selection?.name || data.items?.[0]?.name || data.filter || data.note ||
      (entry.kind === 'drink' ? tr('Drink', '饮品') : tr('Food', '食物'));
    const label = entry.editOf ? tr('Resume changes', '继续修改记录')
      : data.stage === 'result' ? tr('Resume unsaved estimate', '继续未保存的估算')
      : data.stage === 'manual' || data.stage === 'evidence' ? tr('Resume draft', '继续编辑草稿')
        : tr('Resume draft capture', '继续上次拍摄');
    return <div className="draft-line" key={entry.id}>
      <span className="draft-mark" aria-hidden="true">{data.photos?.length ? <Camera size={18} /> : <PencilLine size={18} />}</span>
      <button className="draft-resume" onClick={() => resume({ ...entry, draft: data })}>{label}</button>
      <small>{entry.day && entry.day !== localDay() && dayLabel(entry.day, lang) + ' · '}{name}</small>
      <button className="icon" aria-label={tr('Delete draft', '删除草稿') + ' ' + name} onClick={() => {
        if (window.confirm(tr('Delete this draft?', '删除这份草稿？'))) discard(entry);
      }}><Trash2 size={18} /></button>
    </div>;
  }
  if (!drafts.length) return null;
  return <section className="local-drafts">
    <div className="group-card">
      {row(drafts[0])}
      {drafts.length > 1 && <Disclosure title={tr('More drafts', '其他草稿') + ' · ' + (drafts.length - 1)}>
        {drafts.slice(1).map(row)}
      </Disclosure>}
    </div>
  </section>;
}

export function Journal({ account, signOut, offline, sessionExpired = false, onReauth }) {
  const { lang, tr } = useI18n();
  const params = new URLSearchParams(location.search);
  const requestedDay = params.get('day');
  const initialPending = useRef(params.get('drink'));
  const today = useLocalToday();
  const [recovered] = useState(() => readReview(account, today));
  const priorDay = useRef(today);
  const [day, setDay] = useState(() => journalDate(requestedDay) ? requestedDay : recovered?.viewDay ?? today);
  const [dayDir, setDayDir] = useState('idle');
  const dateTitleRef = useRef(null);
  const shownDay = useRef(day);
  useLayoutEffect(() => {
    const prev = shownDay.current;
    shownDay.current = day;
    if (prev === day || !dateTitleRef.current) return;
    const shift = day < prev ? -10 : 10;
    play(dateTitleRef.current, [
      { transform: `translate3d(${shift}px, 0, 0)`, opacity: 0.45 },
      { transform: 'translate3d(0, 0, 0)', opacity: 1 },
    ], 'nav');
  }, [day]);
  const [homeMotion, setHomeMotion] = useState('initial');
  const [freshId, setFreshId] = useState(null);
  const hadSubpage = useRef(false);
  const [localReady, setLocalReady] = useState(false);
  const [records, setRecords] = useState([]);
  const [settings, setSettings] = useState({});
  const [drafts, setDrafts] = useState([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [localAttempt, setLocalAttempt] = useState(0);
  const [localError, setLocalError] = useState(false);
  // Never sync unfinished confirmation steps as messages or journal entries.
  const [askDrafts, setAskDrafts] = useState(() => recovered
    ? { [recovered.viewDay + '/day']: { preview: recovered.preview, previewQueue: recovered.previewQueue, stepMeta: recovered.stepMeta } } : {});
  const homeKey = day + '/day';
  const homeDraft = askDrafts[homeKey];
  const [pages, setPages] = useState([]);
  const [pendingWrites, setPendingWrites] = useState(0);
  const [waterBusy, setWaterBusy] = useState(false);
  const [repeatBusy, setRepeatBusy] = useState(false);
  const homeBusy = waterBusy || repeatBusy;
  useReviewRecovery(account, day, !pages.some(page => page.draftKey === homeKey),
    homeDraft?.preview, homeDraft?.previewQueue, homeDraft?.stepMeta?.current);
  useLayoutEffect(() => {
    if (pages.length > 0) {
      hadSubpage.current = true;
    } else if (hadSubpage.current) {
      hadSubpage.current = false;
      setHomeMotion('return');
      setDayDir('idle');
    }
  }, [pages.length]);
  useEffect(() => {
    if (!freshId) return;
    const timer = setTimeout(() => setFreshId(null), 1250);
    return () => clearTimeout(timer);
  }, [freshId]);
  useEffect(() => {
    if (priorDay.current === today) return;
    const wasToday = day === priorDay.current;
    priorDay.current = today;
    if (wasToday && !pages.length && !homeDraft && !homeBusy && !moreOpen) selectDate(today);
  }, [today, day, pages.length, homeDraft, homeBusy, moreOpen]);
  const { rememberPosition, rememberTrigger } = useJournalNavigation(pages, moreOpen);
  const [config, setConfig] = useState(null);
  const [notice, setNotice] = useState('');
  const [install, setInstall] = useState(null);
  const [syncState, setSyncState] = useState('idle');
  const appUpdate = useAppUpdate(canSwitch({ pages, askDrafts, localReady, syncState, offline, moreOpen, pendingWrites, homeBusy }));
  const closeMore = useCallback(() => setMoreOpen(false), []);
  const openMore = useCallback(() => setMoreOpen(true), []);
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
  // Each action belongs to the screen that issued it. Batched double taps
  // and late async completions cannot change the next screen's stack.
  const topKey = pages.at(-1)?.key;
  const push = useCallback(page => {
    rememberPosition(page.type);
    closeMore();
    setNotice('');
    if (page.type === 'settings' && !offline) api('/config').then(setConfig).catch(() => {});
    const next = { ...page, key: crypto.randomUUID() };
    setPages(current => current.at(-1)?.key === topKey ? [...current, next] : current);
  }, [offline, rememberPosition, closeMore, topKey]);
  const pop = useCallback(count => {
    rememberPosition();
    setPages(current => current.at(-1)?.key === topKey ? current.slice(0, -count) : current);
  }, [rememberPosition, topKey]);
  const close = useCallback(() => pop(1), [pop]);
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
        merged = await syncAccount(account, { apiFetch: (path, options) => api(path, { ...options, signal }) });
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
  // Large-title date header: weekday as the kicker, day and month as the title.
  const dateHead = useMemo(() => {
    const date = new Date(day + 'T12:00:00');
    const locale = lang === 'zh' ? 'zh-CN' : 'en-GB';
    const sameYear = day.slice(0, 4) === localDay().slice(0, 4);
    return {
      weekday: date.toLocaleDateString(locale, { weekday: 'long' }),
      title: date.toLocaleDateString(locale, { month: 'long', day: 'numeric', year: sameYear ? undefined : 'numeric' }),
    };
  }, [day, lang]);
  const signedConfig = offline ? {} : config ?? { loading: true };
  const localOnly = !signedConfig.questions && !signedConfig.loading;
  const skills = [...builtInSkills, ...(settings.skills ?? [])];
  const sessionBusy = pages.length > 0 || !!homeDraft || homeBusy || moreOpen || pendingWrites > 0;

  useEffect(() => {
    let live = true;
    setLocalReady(false);
    setLocalError(false);
    if (location.search) window.history.replaceState(window.history.state, '', '/');
    Promise.all([recordsFor(account), getLocal(account, 'settings'), draftsFor(account)]).then(([entries, profile, pendingDrafts]) => {
      if (!live) return;
      const restored = normalizeEntries(entries);
      accountRecords.current = restored;
      if (recovered) {
        const remaining = unsavedReview(recovered, restored);
        setAskDrafts(remaining ? { [recovered.viewDay + '/day']: remaining } : {});
      }
      setRecords(restored); setSettings(withShortcutIds(profile) ?? {}); setDrafts(pendingDrafts);
      setLocalError(false);
    }).catch(() => { if (live) setLocalError(true); })
      .finally(() => { if (live) setLocalReady(true); });
    const capture = event => { event.preventDefault(); setInstall(event); };
    window.addEventListener('beforeinstallprompt', capture);
    return () => { live = false; window.removeEventListener('beforeinstallprompt', capture); };
  }, [account, localAttempt]);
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
  async function trackWrite(work) {
    setPendingWrites(count => count + 1);
    try { return await work(); }
    finally { setPendingWrites(count => Math.max(0, count - 1)); }
  }
  function uploadSetting(key, value, updatedAt) {
    if (offline) return;
    void trackWrite(() => pushSetting(key, value, updatedAt)).then(refresh => {
      if (refresh) return runSync();
    }).catch(() => setSyncState('error'));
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
      if (expected && JSON.stringify(recipesFor(latest, kind).find(r => r.id === expected.id)) !== JSON.stringify(expected)) {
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
  async function changeDraft(next, entry, checkpoint = false) {
    const { id, path, kind, asPreset, mixed, record } = entry;
    const editOf = record && { id: record.id, revision: record.revision, updatedAt: record.updatedAt, created: record.created };
    const payload = next && { id, path, kind, asPreset, mixed, editOf, day: next.day || entry.day || day, data: next, savedAt: Date.now() };
    await editJournal(account, async journal => {
      if (payload && !record && (await journal.record(id))) return;
      await replaceDraft(journal, id, payload);
    });
    if (checkpoint) return;
    if (!payload) rememberAsk('preview/' + entry.id, {});
    setDrafts(list => [...(payload ? [payload] : []), ...list.filter(item => item.id !== entry.id)]);
  }
  function resumeDraft(entry) {
    const record = entry.editOf && records.find(row => sameRecordVersion(row, entry.editOf));
    if (entry.editOf && !record && !window.confirm(tr(
      'The original entry changed or was deleted. Review this draft as a new entry?',
      '原记录已修改或删除。要把草稿作为新记录核对吗？'))) return;
    selectDate(entry.day);
    editor(entry.editOf && !record ? 'manual' : entry.path, entry.kind, { ...entry, record });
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
    const { entry: next, setting } = result;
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
    } else if (expected && !expected.pending && next.day !== expected.day) {
      setDay(next.day);
      setNotice(tr(`Moved ${next.name} to ${next.day}.`, `已将「${next.name}」移至 ${next.day}。`));
    } else {
      setNotice(tr(`Saved ${next.name}.`, `已保存「${next.name}」。`));
    }
    accountRecords.current = [...accountRecords.current.filter(value => value.id !== next.id), next];
    setRecords(accountRecords.current);
    setFreshId(next.id);
    if (!offline) void trackWrite(() => pushRecord(next)).then(refresh => {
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
    if (!offline) void trackWrite(() => pushDelete(record.id, deletedAt)).then(async refresh => {
      if (refresh) {
        await runSync();
        if (accountRecords.current.some(row => row.id === record.id)) {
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
  function selectDate(value) {
    if (!journalDate(value)) return;
    if (value !== day) {
      setDayDir(value < day ? 'prev' : 'next');
      setHomeMotion('day');
      setDay(value);
    }
    setNotice('');
  }
  function editor(path, kind, extras = {}) {
    push({ type: 'editor', entry: { path, kind, id: crypto.randomUUID(), day, ...extras } });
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
  async function logItems(items, entryDay = day, shortcut, period, sourceTurn, title) {
    const copies = items.map(item => ({ ...item, id: crypto.randomUUID() }));
    // Replayed reviews share a step ID. Devices answering the same question
    // share a prompt ID. Deliberately repeating a meal gets a new ID.
    const id = typeof sourceTurn === 'string' && /^[a-f0-9-]{36}$/i.test(sourceTurn)
      ? 'ask-' + sourceTurn : crypto.randomUUID();
    return persist({ id, items: copies, day: entryDay, created: entryTime(entryDay),
      kind: items.length === 1 ? items[0].kind : 'both',
      name: mealName(items, { lang, title: title?.trim() }), ...(period && { period }) }, undefined, undefined, shortcut);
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
  async function saveMealUsual(items, name, draftId) {
    if (!canSaveMealPreset(items)) throw new Error(tr('Check food name and portion.', '请核对餐食名称和份量。'));
    const entry = mealPreset(items, name, lang);
    await changeSettings(current => {
      const list = current.meals ?? [];
      const previous = list.find(m => m.name === entry.name);
      if (previous?.id) entry.id = previous.id;
      return { meals: [entry, ...list.filter(m => m.id !== entry.id)] };
    }, draftId);
  }
  async function updateMealUsual(original, next) {
    await changeSettings(current => {
      const list = current.meals ?? [];
      const live = list.find(m => m.id === original.id);
      if (!live || JSON.stringify(live) !== JSON.stringify(original)) {
        throw new Error(tr('This usual changed. Reopen it to check the latest values.', '这条常用餐食有变动，请重新打开后核对。'));
      }
      if (next && list.some(m => m.id !== original.id && m.name === next.name)) {
        throw new Error(tr('A usual with that name already exists.', '已有同名的常用餐食，请换个名称。'));
      }
      return {
        meals: next
          ? list.map(m => m.id === original.id ? { ...next, id: original.id, updatedAt: Date.now() } : m)
          : list.filter(m => m.id !== original.id),
      };
    });
  }
  async function saveEntryAsUsual(record) {
    const items = recordItems(record);
    if (items.length === 1 && items[0].kind === 'drink') {
      await remember(items[0]);
    } else {
      await saveMealUsual(items, record.name);
    }
  }
  function editShortcut(tag, report) {
    editor('manual', 'drink', { asPreset: true, tag, report });
  }
  const addShortcut = report => editShortcut(null, report);
  function editMealUsual(meal, report) {
    editor('manual', 'food', { asMealPreset: true, meal, mixed: true, report });
  }
  const addMealUsual = report => editMealUsual(null, report);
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
    .sort((a, b) => b.created - a.created), [records, day, isPastDay]);

  return <main className="journal" aria-busy={!localReady} onClickCapture={rememberTrigger}>
    {sessionExpired && <div className="session-banner" role="alert">
      <span>{tr('Your session expired. Local entries remain available. Finish the current action, then sign in again to sync.', '登录已失效。本机记录仍然保留。完成当前操作后重新登录即可继续同步。')}</span>
      {onReauth && <button className="text" type="button" disabled={sessionBusy} onClick={onReauth}>
        {sessionBusy ? tr('Finish current action first', '请先完成当前操作') : tr('Sign in again', '重新登录')}
      </button>}
    </div>}
    <AskPassage />
    <div className="journal-home" data-motion={homeMotion} hidden={pages.length > 0}>
      <div className="home-stage">
        <header className="home-header">
          <div className="brand">
            <h1 tabIndex={-1}>
              <span className="sr-only">{tr('FitTwin Food Journal · ', 'FitTwin 餐记 · ')}{dateTitle}</span>
              <span className="date-kicker" aria-hidden="true">{dateHead.weekday}{!isPastDay && <b>{tr('Today', '今天')}</b>}</span>
              <span className="date-title" ref={dateTitleRef} aria-hidden="true">{dateHead.title}<ChevronDown size={20} strokeWidth={2.4} /></span>
            </h1>
            <label className="date-chip">
              <span className="sr-only">{tr('Select date', '选择日期')}</span>
              <input type="date" aria-label={tr('Select date', '选择日期')} value={day} max={today}
                onClick={event => { try { event.currentTarget.showPicker?.(); } catch { /* Some browsers open it natively. */ } }}
                onChange={e => selectDate(e.target.value)} />
            </label>
            <button className="icon brand-settings" type="button" aria-label={tr('Settings', '设置')} onClick={() => push({ type: 'settings' })}>
              <Settings size={21} strokeWidth={1.9} />
            </button>
          </div>
          {!isPastDay && <p className="journal-note" aria-hidden="true">{greeting(tr)}</p>}
          <Week day={day} today={today} entries={records} select={selectDate} />
          {isPastDay && <div className="backfill-bar">
            <span>{tr('Logging to ' + dateTitle, '正在补记 ' + dateTitle)}</span>
            <button type="button" className="text" onClick={() => selectDate(localDay())}><RotateCcw size={16} />{tr('Today', '回到今天')}</button>
          </div>}
          {offline && <p className="home-banner">{tr('Offline · manual logging and local entries are available.', '离线 · 手记和本机资料可以使用。')}</p>}
          {localError && <div className="home-banner" role="alert">
            <span>{tr('Could not open local entries.', '无法打开本机日记。')}</span>
            <button className="text" type="button" onClick={() => { setLocalReady(false); setLocalAttempt(value => value + 1); }}>
              {tr('Retry', '重试')}
            </button>
          </div>}
          {appUpdate.status === 'ready' && <p className="home-banner" role="status">
            {tr('A new version is ready. Finish the current action and it will update automatically.', '新版已就绪。完成当前操作后会自动更新。')}
          </p>}
          {!offline && syncState === 'error' && <div className="home-banner sync-status" role="status">
            <span>{tr('Cloud sync is incomplete.', '云端同步未完成。')}</span>
            <button className="text" type="button" onClick={runSync}>{tr('Retry sync', '重新同步')}</button>
          </div>}
        </header>
        <div className="day-view" key={day} data-dir={dayDir}>
          <section className="home-ledger">
            {notice && <p role="status" className="feedback">{notice}</p>}
            <Daily day={day} ready={localReady} rows={confirmed} records={records} isToday={!isPastDay} push={push} settings={settings}
              onQuickWater={water} onUndo={undoLog} onBusyChange={setWaterBusy} />
          </section>
          <section className="home-records">
            <section className="timeline">
              <QuickRepeat settings={settings} records={records} save={(items, title) => logItems(items, day, undefined, undefined, undefined, title)} undo={undoLog}
                onBusyChange={setRepeatBusy}
                onManage={() => push({ type: 'usuals' })}>
                <h2>{isPastDay ? tr('Entries', '当天记录') : tr("Today's entries", '今天的记录')}
                  {confirmed.length > 0 && <small>{confirmed.length}</small>}
                </h2>
              </QuickRepeat>
              <TimelineList rows={confirmed} showRecord={showRecord} freshId={freshId} capture={() => editor('capture', 'both')} />
            </section>
            <PendingList entries={pendingDrinks} day={day} open={showRecord} />
            <DraftList drafts={drafts} resume={resumeDraft}
              discard={entry => changeDraft(null, entry).catch(() => setNotice(tr('Could not delete draft.', '草稿未删除。')))} />
          </section>
        </div>
      </div>
      <QuickEntry ask={question => askFrom('day', { question })}
        text={homeDraft?.text ?? ''} setText={text => rememberAsk(homeKey, { ...homeDraft, text })}
        pendingReview={homeDraft?.preview?.items?.map(item => item.name).join(lang === 'zh' ? '、' : ', ')}
        capture={() => editor('capture', 'both')}
        openMore={openMore}
        past={isPastDay ? dateTitle : null} />
      {moreOpen && <MoreSheet
        onDismiss={closeMore}
        onUsuals={() => push({ type: 'usuals' })}
        onManual={() => editor('manual', 'food', { mixed: true })}
        onWater={() => push({ type: 'water' })}
        onDrinks={() => editor('manual', 'drink')}
        onSupplements={() => push({ type: 'supplements' })}
        onEvidence={() => editor('evidence', 'both')}
        onLabel={() => editor('label', 'food')}
      />}
    </div>
    {pages.map((page, index) => {
      const record = records.find(value => value.id === page.id);
      let screen;
      if (page.type === 'usuals') {
        screen = <UsualsLibrary initialTab={page.tab} day={day} settings={settings} records={records} back={close}
          onLogItems={(items, title) => logItems(items, day, undefined, undefined, undefined, title)} onUndo={undoLog}
          onAddMeal={addMealUsual} onEditMeal={editMealUsual}
          onAddDrink={addShortcut} onEditDrink={editShortcut}
          onOpenSupplement={openSupplement} onAddSupplement={() => push({ type: 'supplements' })} />;
      } else if (page.type === 'supplements') {
        screen = <SupplementShelf day={day} back={close} settings={settings} open={openSupplement} localOnly={localOnly}
          ask={() => askFrom('day', { topic: 'new-recipe', template: tr('Create a supplement shortcut for ', '帮我创建补剂标签，') })} />;
      } else if (page.type === 'editor') {
        const { entry } = page;
        const manual = entry.path === 'manual' && !entry.asPreset && !entry.asMealPreset && !entry.onResolved;
        const drinkShortcuts = manual && entry.kind === 'drink' && !entry.mixed;
        screen = <RecordEditor entry={entry} day={entry.day} config={signedConfig} tags={settings.tags ?? []} onClose={close}
          sources={drinkShortcuts && <DrinkSources open={editor} />}
          renderAsk={manual && (kind => <AskEntry onClick={() => askFrom(kind)}>{kind === 'drink'
            ? tr('Log a drink or check your caffeine.', '记饮品或查咖啡因。')
            : tr('Describe a meal to log it.', '说说吃了什么，帮你记一餐。')}</AskEntry>)}
          shortcuts={drinkShortcuts && <DrinkShortcuts tags={settings.tags} log={logDrink} records={records} undo={undoLog}
            onManage={() => push({ type: 'usuals', tab: 'drinks' })} onAdd={addShortcut} />}
          onSearch={!entry.onResolved && ((query, kind) => askFrom(kind, { question: tr('Log ', '帮我记 ') + query }))}
          onSavePreset={async item => {
            if (entry.tag) await updateShortcut(entry.tag, item);
            else await remember(item, entry.id);
            const message = !item ? tr(`Removed ${entry.tag.name}.`, `已移除「${entry.tag.name}」。`)
              : entry.tag ? tr(`Updated ${item.name}.`, `已更新「${item.name}」。`)
              : tr(`Added ${item.name} to My usuals.`, `已将「${item.name}」存为常用饮品。`);
            if (entry.onResolved) await entry.onResolved(null, message);
            else (entry.report ?? setNotice)(message);
            close();
          }}
          onSaveMealPreset={async meal => {
            if (entry.meal) await updateMealUsual(entry.meal, meal);
            else await saveMealUsual(meal.items, meal.name, entry.id);
            const message = !meal ? tr(`Removed ${entry.meal.name}.`, `已移除「${entry.meal.name}」。`)
              : entry.meal ? tr(`Updated ${meal.name}.`, `已更新「${meal.name}」。`)
              : tr(`Added ${meal.name} to My usuals.`, `已将「${meal.name}」存为常用餐食。`);
            (entry.report ?? setNotice)(message);
            close();
          }}
          onDraft={(value, checkpoint) => changeDraft(value, entry, checkpoint)}
          onSave={async next => {
            const permission = next.pending && signedConfig.pushKey ? notificationSubscription(signedConfig.pushKey).then(value => ({ value }), error => ({ error })) : null;
            const saved = await persist(next, entry.record, entry.id);
            if (entry.onResolved) await entry.onResolved(saved);
            if (entry.record || entry.onResolved) close();
            else pop(pages.length);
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
          onAsk={(preview, apply) => push({ type: 'ask', preview, apply, draftKey: 'preview/' + entry.id })}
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
          onSaveUsual={saveEntryAsUsual}
          edit={() => editor('edit', record.kind === 'drink' ? 'drink' : 'food', { record, day: record.day })}
          ask={skill => askAbout(record, skill)}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if (page.type === 'ask' && (page.view || page.preview || record)) {
        const entryDay = record?.day ?? page.preview?.day ?? page.day ?? day;
        const dayRowsForAsk = entryDay === day ? rows : records.filter(value => value.day === entryDay).sort(newestMealFirst);
        const resume = askDrafts[page.draftKey];
        const basis = record ?? page.preview;
        const changed = basis && resume && (basis.revision !== resume.revision || basis.updatedAt !== resume.updatedAt);
        screen = <Conversation initial={record ?? page.preview} draft={!!page.preview}
          config={signedConfig} account={account} view={page.view ?? 'meal'} day={entryDay} todayDay={today}
          rows={dayRowsForAsk} allRecords={records} settings={settings}
          initialQuestion={page.initialQuestion} recoverable={page.draftKey === homeKey}
          resume={changed ? { text: resume.text || resume.preview?.question, stale: !!resume.preview } : resume}
          template={page.template} offline={offline} syncedAt={lastSyncedAt.current} onRefresh={runSync} onSyncError={() => setSyncState('error')}
          onLeave={page.draftKey ? value => rememberAsk(page.draftKey, value) : undefined}
          onOpenEntry={showRecord}
          skill={page.skill} back={close}
          onLog={(items, target = entryDay, shortcut, period, sourceTurn) => logItems(items, target, shortcut, period, sourceTurn)}
          onPreset={remember}
          onSaveMealPreset={saveMealUsual}
          onEdit={editItem}
          onDeleteEntry={async target => {
            if (page.preview || !target?.id || !(await forget(target, false))) {
              throw new Error(tr('Could not delete this entry.', '这条记录未删除。'));
            }
            if (page.id === target.id) pop(2);
          }}
          onReplaceRow={async (before, next) => {
            const current = accountRecords.current.find(r => r.id === before.id);
            if (!sameRecordVersion(current, before)) throw new Error(tr('Review the changed entry first.', '记录有变动，请重新核对。'));
            return persist(next, before);
          }}
          onSaveSupplementPreset={async (kind, recipe) => {
            const saved = await saveRecipe(kind, recipe);
            showSavedRecipe(saved);
          }}
          onManualLog={({ kind, day, question }, onResolved) => editor('manual', kind, { day, request: question, mixed: true, onResolved })}
          onOpenCapture={(path, presetName, asPreset, targetDay, onResolved) => editor(path, 'drink', {
            asPreset, day: targetDay, onResolved,
            prefill: presetName ? path === 'manual'
              ? { selection: { ...blankItem('drink'), name: presetName } }
              : { note: presetName, title: presetName } : undefined,
          })}
          save={page.apply ?? persist} onConfirmPending={async (next, shouldClose = true, before = record, shortcut) => {
            const saved = await persist({ ...next, pending: false, remindAt: null }, before, undefined, shortcut);
            if (before.remindAt) await cancelPush(before).catch(() => {});
            if (shouldClose) pop(2);
            return saved;
          }}
          onNutrition={page.view === 'day' ? leave => {
            if (pages.at(-2)?.type === 'nutrition') leave();
            else push({ type: 'nutrition' });
          } : undefined} />;
      } else if (page.type === 'nutrition') {
        screen = <DailyOverview day={day} rows={confirmed} settings={settings} close={close} localOnly={localOnly}
          ask={() => pages.at(-2)?.view === 'day' ? close() : askFrom('day')}
          onCaffeine={() => push({ type: 'caffeine' })} onWater={() => push({ type: 'water' })} />;
      } else if (page.type === 'caffeine') {
        screen = <Caffeine rows={confirmed} day={day} close={close} open={showRecord} localOnly={localOnly}
          ask={() => askFrom('drink', { topic: 'caffeine', template: tr('Given my caffeine intake, what could I drink next?', '按我这一天的咖啡因摄入，下一杯喝什么好？') })} />;
      } else if (page.type === 'water') {
        screen = <WaterLog day={day} records={rows} settings={settings} config={signedConfig} back={close} onAdd={water}
          onUndo={undoLog} onSettings={changeSettings} onEdit={showRecord}
          onDrink={() => editor('manual', 'drink')} ask={() => askFrom('water')}>
          <DrinkShortcuts tags={settings.tags} log={logDrink} records={records} undo={undoLog} />
        </WaterLog>;
      } else if (page.type === 'water-edit' && record) {
        screen = <WaterEdit key={record.revision} record={record} close={close} ask={() => askAbout(record)} save={async next => { await persist(next, record); close(); }}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if (page.type === 'sports') {
        screen = <Supplement day={day} key={page.savedAt} preferredId={page.savedRecipeId} config={signedConfig}
          ask={() => askFrom(page.kind)} kind={page.kind} recipes={recipesFor(settings, page.kind)} back={close}
          remember={(value, expected) => saveRecipe(page.kind, value, expected)}
          save={async item => {
            await logItems([item]);
            pop(pages.length);
          }} />;
      } else if (page.type === 'skills') {
        screen = <Skills custom={settings.skills ?? []} close={close} save={updateSkill} />;
      } else if (page.type === 'settings') {
        screen = <JournalSettings appUpdate={appUpdate} account={account} config={signedConfig} settings={settings} onSettings={changeSettings}
          close={close} offline={offline} syncState={syncState} sync={runSync} install={installApp} signOut={signOut}
          usuals={() => push({ type: 'usuals' })} skills={() => push({ type: 'skills' })} guide={() => push({ type: 'guide' })} />;
      } else if (page.type === 'guide') {
        screen = <section className="screen guide-page"><Top title={tr('How to capture photos', '如何拍照识别')} back={close} />
          <figure className="sheet guide-step"><img className="guide-img" src={plate} alt={tr('Plate from above', '固定餐盘')} /><figcaption>{tr('Capture the whole meal clearly from above.', '从上方把整份拍清楚。')}</figcaption></figure>
          <figure className="sheet guide-step"><img className="guide-img" src={grip} alt={tr('Phone angle from the side', '用手握住手机')} /><figcaption>{tr('For two angles, move the phone to the side while keeping the lens aimed at the same dish.', '双角度时，把手机移到一侧，镜头继续对着同一份食物。')}</figcaption></figure>
          <button className="primary" type="button" onClick={() => editor('capture', 'both')}><Camera size={18} />{tr('Take photo', '拍餐食')}</button>
        </section>;
      }
      return <div key={page.key} data-journal-page={page.type} hidden={index !== pages.length - 1}>{screen ?? <section className="screen"><Top title={tr('Entry details', '记录详情')} back={close} /><Meta>{tr('This entry is no longer available.', '这条记录已处理。')}</Meta></section>}</div>;
    })}
  </main>;
}
