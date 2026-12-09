import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, Camera, ChevronRight, Coffee, Droplet, LogOut, ScanLine, Sparkles, Utensils } from 'lucide-react';
import { api, notificationSubscription } from './api.js';
import { localizeSkill, nutrientUnit, useI18n } from './i18n.js';
import { deleteRecord, getLocal, localDay, recordsFor, saveRecord, setLocal } from './local.js';
import { markLocalDeleted, pushDelete, pushRecord, pushSetting, recordLocalSettingTime, syncAccount } from './sync.js';
import { amountUnit, intake, recordItems, summarize } from '../shared/nutrition.js';
import { dailyAdvice } from '../shared/advice.js';
import { DailyOverview, NutrientChart } from './DailyPlan.jsx';
import { drinkPreset, mealName, revisedRecord, waterItem } from '../shared/journal-context.js';
import { Conversation } from './Conversation.jsx';
import { RecordEditor } from './RecordEditor.jsx';
import { builtInSkills, Drinks, PendingDrink, Skills, Supplement, WaterLog } from './JournalTools.jsx';
import { Amount, AskEntry, Disclosure, ItemEnergy, Meta, number, portionText, PortionRuler, Sources, SupplementAmounts, time, Top, useCalibrated } from './ui.jsx';
import plate from './assets/plate.png';
import grip from './assets/grip.png';

const cardMetrics = ['protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'caffeine'];
const dayLabel = (day, lang) => new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  .format(new Date(day + 'T12:00:00'));

function Week({ day, entries, select }) {
  const { lang, tr } = useI18n();
  const today = localDay();
  const start = new Date(day + 'T12:00:00');
  start.setDate(start.getDate() - start.getDay());
  const weekdays = lang === 'zh' ? ['日', '一', '二', '三', '四', '五', '六'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return <div className="week" aria-label={tr('Weekly records', '本周记录')}>
    {weekdays.map((label, i) => {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      const key = localDay(date);
      return <button key={key} aria-label={key} aria-pressed={day === key} aria-current={key === today ? 'date' : undefined} disabled={key > today} onClick={() => select(key)}>
        <span>{label}</span><strong>{date.getDate()}</strong><span className={entries.some(record => record.day === key && !record.pending) ? 'record-mark filled' : 'record-mark'} />
      </button>;
    })}
  </div>;
}

function Daily({ day, rows, showAdvice, showNutrition, openWater, goal, weight }) {
  const { lang, tr } = useI18n();
  const summary = summarize(rows);
  const hasPartial = cardMetrics.some(key => summary[key].known > 0 && summary[key].known < summary[key].total);
  const foodCount = rows.filter(record => recordItems(record).some(item => ['food', 'supplement'].includes(item.kind))).length;
  const drinkCount = rows.filter(record => recordItems(record).some(item => item.kind === 'drink')).length;
  const kcal = useCalibrated(summary.kcal.total ? summary.kcal.value : null);
  return <>
    <section className="energy">
      <Meta>{tr('Recorded energy', '已记录热量')}</Meta>
      <div className="energy-figure"><strong className={kcal == null ? 'is-empty' : undefined}>{number(kcal)}</strong><span>{nutrientUnit('kcal', lang)}</span></div>
      <svg className="energy-stroke" viewBox="0 0 120 8" preserveAspectRatio="none" aria-hidden="true">
        <path pathLength="1" d="M2 5.5C24 1.5 44 6.5 66 4S104 1.8 118 3.6" />
      </svg>
      <div className="energy-meta">
        <span>{tr(`${foodCount} food · ${drinkCount} drink`, `${foodCount} 笔食物 · ${drinkCount} 笔饮品`)}</span>
      </div>
    </section>
    <section className="nutrition-card">
      <button className="row nutrition-title" onClick={showNutrition}>
        <h3>{tr('Daily nutrition', '每日营养摄入')}</h3><span>{tr('Details', '详情')} <ChevronRight size={16} /></span>
      </button>
      <NutrientChart total={summary} metrics={cardMetrics} weight={weight} />
      {hasPartial && <Meta>{tr('* Totals reflect known values only.', '* 仅合计已知数值。')}</Meta>}
      <div className="daily-advice">
        <div className="daily-advice-copy">
          <strong>{day === localDay() ? tr('Today’s advice', '今日建议') : tr('Daily advice', '当日建议')}</strong>
          <p>{dailyAdvice(summary, weight, goal, lang)[0]}</p>
        </div>
        <AskEntry compact onClick={showAdvice} capabilities={[
          tr('Next meal', '下餐建议'),
          tr('What-if', '假设推演'),
          tr('Log by chat', '对话记餐'),
        ]}>
          {tr('Ask what to eat, plan training meals, or log by text.', '问下餐吃什么、练后怎么配，或直接说吃了什么。')}
        </AskEntry>
      </div>
    </section>
    <section className="water-card">
      <div className="row"><h3>{tr('Water', '饮水')}</h3><button className="text" onClick={openWater}>{tr('View log', '查看记录')} <ChevronRight size={15} /></button></div>
      <div className="row"><span><Droplet size={17} /> {number(summary.fluid.value)} mL</span>{goal > 0 && <Meta>{tr(`Goal ${number(goal)} mL`, `目标 ${number(goal)} mL`)}</Meta>}</div>
      {goal > 0 && <progress aria-label={tr('Water progress', '饮水进度')} value={summary.fluid.value ?? 0} max={goal} />}
    </section>
  </>;
}

function Caffeine({ rows, close, ask }) {
  const { tr } = useI18n();
  const total = summarize(rows);
  const byCaffeine = rows.flatMap(record => recordItems(record).map(item => ({ name: item.name, amount: intake(item).caffeine })))
    .filter(item => item.amount != null && item.amount > 0);
  return <section className="screen">
    <Top title={tr('Caffeine', '咖啡因')} back={close} />
      <h3>{tr(`Recorded ${total.caffeine.known ? number(total.caffeine.value) : '—'} mg`, `已记录 ${total.caffeine.known ? number(total.caffeine.value) : '—'} mg`)}</h3>
      {byCaffeine.map((item, i) => <div className="row" key={i}><span>{item.name}</span><span>{number(item.amount)} mg</span></div>)}
      <Meta>{tr('The U.S. FDA cites 400 mg/day as a general reference for most healthy adults. Sensitivity, medications, and health conditions vary by person.', '美国 FDA 给多数健康成年人的一般参考值是一天 400 mg。个体敏感度、药物和健康状况会影响适用范围。')}</Meta>
      <a href="https://www.fda.gov/consumers/consumer-updates/spilling-beans-how-much-caffeine-too-much" target="_blank" rel="noreferrer">{tr('FDA caffeine overview', 'FDA 咖啡因说明')}</a>
    <AskEntry onClick={ask} capabilities={[
      tr('Caffeine check', '查咖啡因'),
      tr('Next drink', '下一杯建议'),
    ]}>{tr('Return to Ask AI to check caffeine and pick your next drink.', '回到 Ask AI，问问今天的咖啡因和下一杯怎么选。')}</AskEntry>
  </section>;
}

function Food({ back, open, ask }) {
  const { tr } = useI18n();
  return <section className="screen">
    <Top title={tr('Log food', '记食物')} back={back} />
    <div className="columns">
      <button className="primary" onClick={() => open('capture', 'food')}><Camera size={20} />{tr('Take photo', '拍食物')}</button>
      <button className="secondary" onClick={() => open('label', 'food')}><ScanLine size={20} />{tr('Scan label', '拍营养表')}</button>
    </div>
    <AskEntry onClick={ask} capabilities={[
      tr('Log by text', '文字记餐'),
      tr('Estimate nutrition', '估算热量营养'),
      tr('Meal advice', '搭配建议'),
    ]}>{tr('Describe what you ate to log it, or ask about your meal.', '说说吃了什么直接记录，或问问这餐怎么搭配。')}</AskEntry>
    <div className="row drink-links">
      <button className="text" onClick={() => open('evidence', 'both')}>{tr('Photos & orders', '相册与订单')}</button>
      <button className="text" onClick={() => open('manual', 'food')}>{tr('Food list & manual entry', '食物库与手动记录')}</button>
    </div>
  </section>;
}

function Details({ record, close, edit, ask, remove, skills }) {
  const { lang, tr } = useI18n();
  const [menu, setMenu] = useState(false);
  const photo = record.photos?.[0]?.data ?? record.photo;
  const total = summarize([record]);
  return <section className="screen conversation">
    <Top title={record.kind === 'drink' ? tr('Drink details', '饮品详情') : tr('Meal details', '餐食详情')} back={close}
      action={<button className="text" aria-label={tr('Meal options', '餐食选项')} aria-expanded={menu} onClick={() => setMenu(!menu)}>{tr('Options', '选项')}</button>} />
    {menu && <div className="stack menu">
      <button onClick={edit}>{tr('Edit name, time, photo, or note', '修改名称、时间、照片或备注')}</button>
      <button onClick={() => ask(null, true)}>{tr('Portion & label', '份量与标签')}</button>
      <button className="text" onClick={remove}>{tr('Delete this entry', '删除这笔记录')}</button>
    </div>}
    <header className="detail-head">
      <h2 className="detail-name">{record.name}</h2>
      <Meta>{record.day} {time(record.created)}</Meta>
    </header>
    {photo && <img className="meal-preview" src={photo} alt={record.name} />}
    <div className="detail-energy">
      <Meta>{tr('Recorded energy', '已记录热量')}</Meta>
      <div className="energy-figure"><strong className={total.kcal.total ? undefined : 'is-empty'}>{total.kcal.total ? number(total.kcal.value) : '—'}</strong><span>{nutrientUnit('kcal', lang)}</span></div>
    </div>
    {recordItems(record).map(item => <div className="record-edit-row stack" key={item.id}>
      <div className="row"><span>{item.name}</span>{!(item.served > 0) && <span>{portionText(item)}</span>}</div>
      <PortionRuler served={item.served} original={item.original?.served ?? null} consumed={item.consumed} unit={amountUnit(item)} />
      {(total.kcal.total > 1 || item.fallbackLabel) && <ItemEnergy item={item} />}
      {item.kind === 'supplement' && <SupplementAmounts item={item} />}
      {item.referenceRecipe && <Meta>{tr('Recommended order', '官网推荐点单')} · {item.referenceRecipe}</Meta>}
      <Sources links={item.sources} />
      {item.label && <Meta>{tr(`Nutrition label · per 100 ${item.label.basis}`, `包装标签 · 每 100 ${item.label.basis}`)}</Meta>}
    </div>)}
    {record.note && <p className="note">{record.note}</p>}
    <Disclosure title={tr('Meal breakdown', '餐食明细')}>
      {recordItems(record).filter(item => item.original).map(item => <p key={item.id}>{tr(`Original estimate ${item.original.name} · ${number(item.original.served)} ${amountUnit(item)}`, `原始估算 ${item.original.name} · ${number(item.original.served)} ${amountUnit(item)}`)}</p>)}
      {(record.portionHistory ?? []).map((update, i) => <p key={i}>{time(update.when)} · {update.name} · {portionText({ ...update, consumed: update.amount })}</p>)}
      {(record.conversation ?? []).filter(turn => turn.saved).map(turn => <p key={turn.id}>{turn.answer}</p>)}
      <div className="chips">{skills.map(raw => {
        const skill = localizeSkill(raw, lang);
        return <button className="skill-chip" key={skill.id} onClick={() => ask(raw)}><Sparkles size={14} aria-hidden="true" />{skill.name}</button>;
      })}</div>
    </Disclosure>
    <div className="chat-composer">
      <AskEntry onClick={() => ask()} capabilities={record.kind === 'drink'
        ? [tr('Edit portion', '改份量'), tr('Save shortcut', '存为常用'), tr('Ask & skills', '问答与技能')]
        : [tr('Edit portion', '改份量'), tr('Fix item', '更正食物'), tr('Ask & skills', '问答与技能')]}>{record.kind === 'drink'
        ? tr('Say “I drank half”, save a shortcut or ask about this drink.', '说「我只喝了半杯」、存为常用，或问这杯的营养。')
        : tr('Say “I ate half” to change the portion, or ask about this meal.', '说「我只吃了一半」改份量，也可以问这餐的营养。')}</AskEntry>
    </div>
  </section>;
}

function WaterEdit({ record, close, save, remove, ask }) {
  const { tr } = useI18n();
  const [clock, setClock] = useState(new Date(record.created).toTimeString().slice(0, 5));
  const current = recordItems(record)[0];
  const [ml, setMl] = useState(current.consumed ?? '');
  const [error, setError] = useState('');
  return <section className="screen">
    <Top title={tr('Edit water', '修改饮水')} back={close} />
    <AskEntry onClick={ask} capabilities={[
      tr('Adjust volume', '对话改水量'),
      tr('Hydration Q&A', '饮水建议'),
    ]}>{tr('Change the amount or ask about hydration.', '说说新水量，或问问今天的饮水安排。')}</AskEntry>
    <Amount label={tr('Volume (mL)', '水量 (mL)')} value={ml} onChange={setMl} />
    <label>{tr('Time', '时间')}<input type="time" value={clock} onChange={event => setClock(event.target.value)} /></label>
    <div className="chips"><button className="primary" disabled={!ml || Number(ml) <= 0 || Number(ml) > 100000 || !clock || new Date(record.day + 'T' + clock).getTime() > Date.now()} onClick={() =>
      save({ ...record, created: new Date(record.day + 'T' + clock).getTime(), items: [{ ...current, served: Number(ml), consumed: Number(ml) }] }).catch(issue => setError(issue.message))}>{tr('Save', '保存')}</button>
      <button className="text" onClick={remove}>{tr('Delete water entry', '删除这笔白水')}</button></div>
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}

export function Journal({ account, signOut, offline }) {
  const { lang, toggleLang, tr } = useI18n();
  const params = new URLSearchParams(location.search);
  const requestedDay = params.get('day');
  const initialPending = useRef(params.get('drink'));
  const [day, setDay] = useState(/^\d{4}-\d{2}-\d{2}$/.test(requestedDay) && requestedDay <= localDay() ? requestedDay : localDay());
  const [records, setRecords] = useState([]);
  const [settings, setSettings] = useState({});
  const [draft, setDraft] = useState(null);
  const [pages, setPages] = useState([]);
  const [config, setConfig] = useState({});
  const [notice, setNotice] = useState('');
  const [install, setInstall] = useState(null);
  const [installHelp, setInstallHelp] = useState(false);
  const [syncState, setSyncState] = useState('idle');
  const syncing = useRef(false);
  const lastSyncedAt = useRef(0);
  const push = useCallback(page => {
    if (page.type === 'settings' && !offline) api('/config').then(setConfig).catch(() => {});
    setPages(current => [...current, { ...page, key: crypto.randomUUID() }]);
  }, [offline]);
  const close = useCallback(() => setPages(current => current.slice(0, -1)), []);
  const accountRecords = useRef(records);
  const normalizeEntries = useCallback(entries => entries.map(entry => ({
    ...entry, items: recordItems(entry).map((item, i) => ({ ...item, id: item.id ?? `${entry.id}-${i}` })),
  })), []);
  const runSync = useCallback(async () => {
    if (offline || syncing.current) return;
    syncing.current = true;
    setSyncState('syncing');
    try {
      const merged = await syncAccount(account);
      const restored = normalizeEntries(merged.records);
      accountRecords.current = restored;
      setRecords(restored);
      setSettings(merged.settings ?? {});
      lastSyncedAt.current = Date.now();
      setSyncState('synced');
    } catch {
      setSyncState('error');
    } finally {
      syncing.current = false;
    }
  }, [account, normalizeEntries, offline]);
  const rows = records.filter(record => record.day === day).sort((a, b) => b.created - a.created);
  const todayCaffeine = summarize(records.filter(record => record.day === localDay())).caffeine;
  const signedConfig = offline ? {} : config;
  const skills = [...builtInSkills, ...(settings.skills ?? [])];

  useEffect(() => {
    let live = true;
    Promise.all([recordsFor(account), getLocal(account, 'settings'), getLocal(account, 'draft')]).then(([entries, profile, pendingDraft]) => {
      if (!live) return;
      const restored = normalizeEntries(entries);
      accountRecords.current = restored;
      setRecords(restored); setSettings(profile ?? {}); setDraft(pendingDraft ?? null);
      const current = entries.find(record => record.id === initialPending.current && record.pending);
      if (current) push({ type: 'pending', id: current.id });
      else if (initialPending.current) setNotice(tr('This pending drink was already handled or saved on another device.', '这条待确认饮品已处理，或保存在另一台设备。'));
      initialPending.current = null;
      if (location.search) history.replaceState(null, '', '/');
      if (!offline) void runSync();
    }).catch(() => { if (live) setNotice(tr('Could not open the local journal.', '无法打开本机日记。')); });
    const capture = event => { event.preventDefault(); setInstall(event); };
    window.addEventListener('beforeinstallprompt', capture);
    return () => { live = false; window.removeEventListener('beforeinstallprompt', capture); };
  }, [account]);
  useEffect(() => {
    if (!offline) {
      api('/config').then(setConfig).catch(() => {});
      void runSync();
    }
  }, [offline, runSync]);
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === 'visible' && !offline && Date.now() - lastSyncedAt.current > 15_000) {
        void runSync();
      }
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [offline, runSync]);
  useEffect(() => { window.scrollTo(0, 0); }, [pages.length]);

  async function changeSettings(next) {
    const updatedAt = Date.now();
    await Promise.all([setLocal(account, 'settings', next), recordLocalSettingTime(account, 'settings', updatedAt)]);
    setSettings(next);
    if (!offline) void pushSetting('settings', next, updatedAt).catch(() => setSyncState('error'));
  }
  async function changeDraft(next, entry) {
    const payload = next && { ...entry, day: entry.day ?? day, data: next };
    await setLocal(account, 'draft', payload);
    setDraft(payload);
  }
  async function persist(record) {
    const next = { ...record, account, day: record.day ?? day, updatedAt: Date.now() };
    await saveRecord(next);
    accountRecords.current = [...accountRecords.current.filter(value => value.id !== next.id), next];
    setRecords(accountRecords.current);
    if (!offline) void pushRecord(next).catch(() => setSyncState('error'));
  }
  async function forget(record, confirm = true) {
    if (confirm && !window.confirm(record.pending ? tr('Delete this pending drink?', '删除这条待确认饮品？') : tr('Delete this entry?', '删除这笔记录？'))) return false;
    try {
      const deletedAt = Date.now();
      await Promise.all([deleteRecord(account, record.id), markLocalDeleted(account, record.id, deletedAt)]);
      accountRecords.current = accountRecords.current.filter(value => value.id !== record.id);
      setRecords(accountRecords.current);
      if (!offline) void pushDelete(record.id, deletedAt).catch(() => setSyncState('error'));
      if (record.pending && config.pushKey) await cancelPush(record).catch(() => {});
      return true;
    } catch { setNotice(tr('Could not delete entry. Try again.', '记录未删除，请重试。')); return false; }
  }
  async function water(volume, note = '') {
    const id = crypto.randomUUID();
    const item = waterItem(volume, lang);
    await persist({ id, kind: 'water', name: item.name, day, created: logTime(), note, items: [item] });
  }
  function selectDate(value) { if (value && value <= localDay()) setDay(value); }
  function editor(path, kind, extras = {}) {
    push({ type: 'editor', entry: { path, kind, id: crypto.randomUUID(), day, ...extras } });
  }
  function showRecord(record) {
    push({ type: record.pending ? 'pending' : record.kind === 'water' ? 'water-edit' : 'details', id: record.id });
  }
  async function schedule(record, subscriptionPromise) {
    const subscription = await (subscriptionPromise ?? notificationSubscription(signedConfig.pushKey));
    const result = await api(`/reminders/${record.id}`, { method: 'PUT', body: { date: record.day, subscription } });
    const current = accountRecords.current.find(value => value.id === record.id);
    if (!current?.pending) { await cancelPush(record); return; }
    await persist({ ...current, remindAt: result.due });
  }
  async function cancelPush(record) {
    await api(`/reminders/${record.id}`, { method: 'DELETE' });
  }
  function askFrom(view, showChart = false) { push({ type: 'ask', view, showChart }); }
  function logTime() {
    return new Date(day + 'T' + new Date().toTimeString().slice(0, 8)).getTime();
  }
  async function logItems(items) {
    const copies = items.map(item => ({ ...item, id: crypto.randomUUID() }));
    await persist({ id: crypto.randomUUID(), items: copies, day, created: logTime(),
      kind: items.length === 1 ? items[0].kind : 'both',
      name: mealName(items, { lang }) });
  }
  function logDrink(tag) { return logItems([drinkPreset(tag)]); }
  async function editItem(before, item) {
    const latest = accountRecords.current.find(row => row.id === before.id);
    const next = latest?.revision === before.revision && latest && revisedRecord(latest, item);
    if (!next) throw new Error(tr('The entry changed. Check it again before saving.', '这条记录有变动，请重新核对后保存。'));
    await persist(next);
  }
  async function remember(item) {
    const tag = drinkPreset(item);
    const others = (settings.tags ?? []).filter(t => t.name !== tag.name || t.served !== tag.served);
    await changeSettings({ ...settings, tags: [tag, ...others] });
  }
  async function updateTag(oldId, nextTag) {
    await changeSettings({
      ...settings,
      tags: (settings.tags ?? []).map(t => (t.id === oldId ? { ...nextTag, id: oldId } : t)),
    });
  }
  async function removeTag(tag) {
    if (!window.confirm(tr(`Remove the shortcut for ${tag.name}?`, `移除「${tag.name}」快捷按钮？`))) return;
    await changeSettings({ ...settings, tags: settings.tags.filter(t => t.id !== tag.id) });
  }
  async function installApp() {
    if (!install) { setInstallHelp(true); return; }
    await install.prompt(); setInstall(null);
  }

  function openLogForToday(type) {
    const today = localDay();
    if (day !== today) selectDate(today);
    push({ type });
  }
  const isPastDay = day !== localDay();
  const shortDay = day.slice(5);

  return <main className="journal">
    <div hidden={pages.length > 0}>
      <header>
        <div className="row brand"><strong className="wordmark">FitTwin</strong><div className="row brand-actions">
          <button className="text" type="button" onClick={toggleLang} aria-label={tr('Switch to Chinese', '切换到英文')}>{lang === 'en' ? '中文' : 'EN'}</button>
        </div></div>
        <div className="row day-title"><h1><Utensils size={22} />{tr('Food Journal', '饮食日志')}</h1>
          <label className="date-chip"><span>{dayLabel(day, lang)}</span><CalendarDays size={16} />
            <input type="date" aria-label={tr('Select date', '选择日期')} value={day} max={localDay()} onChange={e => selectDate(e.target.value)} /></label></div>
        <Week day={day} entries={records} select={selectDate} />
        {offline && <Meta>{tr('Offline · manual logging and local entries are available.', '离线 · 手记和本机资料可以使用。')}</Meta>}
      </header>
      <nav className="log-actions" aria-label={tr('Add entry', '新增记录')}>
        <button className="primary" onClick={() => openLogForToday('food')}><Utensils size={20} />{tr('Food', '记食物')}</button>
        <button className="secondary" onClick={() => openLogForToday('drinks')}><Coffee size={20} />{tr('Drinks', '记饮品')}</button>
      </nav>
      {isPastDay && <div className="backfill-bar row" role="region" aria-label={tr(`Backfill ${shortDay}`, `补记到 ${shortDay}`)}>
        <span className="muted">{tr(`Viewing ${shortDay} · top buttons log to today`, `正在回看 ${shortDay} · 顶部默认记到今天`)}</span>
        <span className="backfill-actions">
          <button type="button" className="text" onClick={() => push({ type: 'food' })}>{tr(`Backfill food (${shortDay})`, `补记食物到 ${shortDay}`)}</button>
          <button type="button" className="text" onClick={() => push({ type: 'drinks' })}>{tr(`Backfill drink (${shortDay})`, `补记饮品到 ${shortDay}`)}</button>
        </span>
      </div>}
      <div className="day-view" key={day}>
        {notice && <p role="status" className="feedback">{notice}</p>}
        {rows.some(record => record.pending) && <section className="pending-strip">
          <h3>{tr('Pending drinks', '待确认饮品')}</h3>
          {rows.filter(record => record.pending).map(record => <button className="row" key={record.id} onClick={() => showRecord(record)}><span>{record.name}</span><ChevronRight size={18} /></button>)}
        </section>}
        {draft && <button className="text" onClick={() => {
          const { data, ...entry } = draft;
          selectDate(entry.day); editor(entry.path, entry.kind, { ...entry, draft: data });
        }}><Camera size={17} />{draft.data.stage === 'result' ? tr('Resume unsaved estimate', '继续未保存的估算') : tr('Resume draft capture', '继续上次拍摄')}</button>}
        <Daily day={day} rows={rows.filter(record => !record.pending)} showAdvice={() => askFrom('day')}
          showNutrition={() => askFrom('day', true)} openWater={() => push({ type: 'water' })} goal={settings.waterGoal} weight={settings.weight} />
        <section className="timeline">
          <div className="row timeline-head"><h2>{day === localDay() ? tr("Today's entries", '今天的记录') : tr('Entries', '当天记录')}</h2><small>{tr(`${rows.filter(record => !record.pending).length}`, `${rows.filter(record => !record.pending).length} 笔`)}</small></div>
          <div className="timeline-list">
            {!rows.some(record => !record.pending) && <div className="empty"><img src={plate} alt="" /><p>{tr('Tap Food or Drinks to start your journal.', '点「记食物」或「记饮品」开始记录。')}</p></div>}
            {rows.filter(record => !record.pending).map(record => {
              const photo = record.photos?.[0]?.data ?? record.photo;
              const total = summarize([record]);
              return <button key={record.id} className="entry" onClick={() => showRecord(record)}>
                <time>{time(record.created)}</time>
                <span className="entry-mark">{photo ? <img src={photo} alt="" /> : record.kind === 'water' ? <Droplet /> : record.kind === 'drink' ? <Coffee /> : <Utensils />}</span>
                <span className="entry-text">{record.name}<small>{recordItems(record).length > 1 ? tr(`${recordItems(record).length} items`, `${recordItems(record).length} 项`) : portionText(recordItems(record)[0])}</small></span>
                <span className="entry-value">{record.kind === 'water' ? `${number(total.fluid.value)} mL` : `${total.kcal.total ? number(total.kcal.value) : '—'} ${nutrientUnit('kcal', lang)}`}</span>
                <ChevronRight size={16} />
              </button>;
            })}
          </div>
        </section>
      </div>
      <footer className="home-footer" aria-label={tr('Account & tools', '账号与工具')}>
        <div className="row home-footer-account">
          <span className="muted">{account}</span>
          <button className="text" type="button" onClick={() => signOut().catch(error => setNotice(error.message))}><LogOut size={15} />{tr('Sign out', '退出登录')}</button>
        </div>
        <div className="chips home-footer-links">
          <button type="button" onClick={() => push({ type: 'settings' })}>{tr('Settings', '设置')}</button>
          <button type="button" onClick={() => push({ type: 'skills' })}>{tr('Skill library', '技能库')}</button>
          <button type="button" onClick={() => push({ type: 'guide' })}>{tr('How to capture photos', '如何拍照识别')}</button>
        </div>
      </footer>
    </div>
    {pages.map((page, index) => {
      const record = records.find(value => value.id === page.id);
      let screen;
      if (page.type === 'food') {
        screen = <Food back={close} open={editor} ask={() => askFrom('food')} />;
      } else if (page.type === 'drinks') {
        screen = <Drinks back={close} open={path => editor(path, 'drink')} water={() => push({ type: 'water' })}
          ask={() => askFrom('drink')} sports={kind => push({ type: 'sports', kind })}
          tags={settings.tags} log={logDrink} remove={removeTag} updateTag={updateTag}
          addTag={() => editor('manual', 'drink', { asPreset: true })} />;
      } else if (page.type === 'editor') {
        const { entry } = page;
        screen = <RecordEditor entry={entry} day={entry.day} config={signedConfig} tags={settings.tags ?? []} onClose={close}
          onSavePreset={async item => {
            await remember(item);
            if (draft?.id === entry.id) await changeDraft(null, entry);
            setNotice(tr(`Added ${item.name} to My drinks.`, `已将「${item.name}」存为常用饮品。`));
            close();
          }}
          onDraft={value => changeDraft(value, { path: entry.path, kind: entry.kind, id: entry.id, day: entry.day })
            .catch(() => setNotice(tr('Could not save draft.', '草稿未能保存。')))}
          onSave={async next => {
            const permission = next.pending && signedConfig.pushKey ? notificationSubscription(signedConfig.pushKey).then(value => ({ value }), error => ({ error })) : null;
            await persist(next);
            if (draft?.id === entry.id) await changeDraft(null, entry);
            if (entry.record) close();
            else setPages([]);
            if (permission) {
              const result = await permission;
              if (result.error) setNotice(tr('Could not schedule reminder. You can still confirm the drink in your journal.', '这条提醒未能设置。你仍可在餐记确认饮用量。'));
              else await schedule(next, Promise.resolve(result.value)).catch(() => setNotice(tr('Could not schedule reminder. You can still confirm the drink in your journal.', '这条提醒未能设置。你仍可在餐记确认饮用量。')));
            } else if (next.pending) setNotice(tr('Saved to Pending drinks. Push notifications are off.', '已加入待确认饮品。通知推送暂未开启。'));
          }}
          onAsk={(preview, apply) => push({ type: 'ask', preview, apply })}
        />;
      } else if (page.type === 'pending' && record) {
        screen = <PendingDrink record={record} close={close} reminders={!!signedConfig.pushKey}
          ask={() => push({ type: 'ask', id: record.id })}
          confirm={async next => { await persist(next); if (record.remindAt) await cancelPush(record).catch(() => {}); close(); }}
          postpone={async () => { await schedule(record); close(); }}
          cancel={async () => { await cancelPush(record); await persist({ ...record, remindAt: null }); }}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if (page.type === 'details' && record) {
        screen = <Details record={record} close={close} skills={skills}
          edit={() => editor('edit', record.kind === 'drink' ? 'drink' : 'food', { record, day: record.day })}
          ask={(skill, editPortion) => push({ type: 'ask', id: record.id, skill, editPortion })}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if (page.type === 'ask' && (page.view || page.preview || record)) {
        const entryDay = record?.day ?? page.preview?.day ?? day;
        const dayRowsForAsk = records.filter(value => value.day === entryDay);
        const dayCaffeineForAsk = summarize(dayRowsForAsk.filter(value => !value.pending)).caffeine;
        screen = <Conversation initial={record ?? page.preview} draft={!!page.preview} today={todayCaffeine} dayCaffeine={dayCaffeineForAsk}
          config={signedConfig} account={account} view={page.view ?? 'meal'} day={entryDay} todayDay={localDay()}
          rows={dayRowsForAsk} allRecords={records} settings={settings}
          skill={page.skill} editPortion={page.editPortion} back={close} onLog={logItems} onPreset={remember} onEdit={editItem}
          onDeleteEntry={async target => {
            if (await forget(target, false)) setPages(current => current.slice(0, Math.max(0, current.length - 2)));
          }}
          onSaveSupplementPreset={(kind, recipe) => changeSettings({ ...settings, sports: { ...settings.sports, [kind]: recipe } })}
          onOpenCapture={(path, presetName, asPreset) => editor(path, 'drink', {
            asPreset,
            draft: presetName ? { note: presetName, title: presetName } : undefined,
          })}
          save={page.apply ?? persist} onConfirmPending={async (next, shouldClose = true) => {
            await persist({ ...next, pending: false, remindAt: null });
            if (next.remindAt) await cancelPush(next).catch(() => {});
            if (shouldClose) setPages(current => current.slice(0, -2));
          }}>
          {page.view === 'day' && <DailyOverview day={day} rows={rows} settings={settings}
            showChart={page.showChart} onCaffeine={() => push({ type: 'caffeine' })} />}
        </Conversation>;
      } else if (page.type === 'caffeine') {
        screen = <Caffeine rows={rows.filter(row => !row.pending)} close={close} ask={close} />;
      } else if (page.type === 'water') {
        screen = <WaterLog records={rows} settings={settings} config={signedConfig} back={close} onAdd={water}
          onUndo={async item => { if (!(await forget(item, false))) throw new Error(tr('Could not undo water entry. Try again.', '撤销饮水失败，请重试。')); }}
          onSettings={changeSettings} onEdit={showRecord} onDrink={() => push({ type: 'drinks' })}
          logDrink={logDrink} ask={() => askFrom('water')} />;
      } else if (page.type === 'water-edit' && record) {
        screen = <WaterEdit key={record.revision} record={record} close={close} ask={() => push({ type: 'ask', id: record.id })} save={async next => { await persist(next); close(); }}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if (page.type === 'sports') {
        screen = <Supplement config={signedConfig} ask={() => askFrom(page.kind)} kind={page.kind} preset={settings.sports?.[page.kind]} back={close}
          remember={value => changeSettings({ ...settings, sports: { ...settings.sports, [page.kind]: value } })}
          save={async item => {
            await logItems([item]);
            setPages([]);
          }} />;
      } else if (page.type === 'skills') {
        screen = <Skills custom={settings.skills ?? []} close={close} save={value => changeSettings({ ...settings, skills: value })} />;
      } else if (page.type === 'settings') {
        screen = <section className="screen">
          <Top title={tr('Settings', '设置')} back={close} />
          <div className="row"><span>{tr('Account', '账号')}</span><span>{account}</span></div>
          <div className="row">
            <span>{tr('Cloud sync', '云端同步')}</span>
            <span>{offline
              ? tr('Offline (syncs when online)', '离线（联网后自动同步）')
              : syncState === 'syncing'
                ? tr('Syncing…', '正在同步…')
                : syncState === 'error'
                  ? tr('Needs retry', '待重试')
                  : tr('Synced', '已同步')}</span>
          </div>
          {!offline && <button className="secondary" type="button" disabled={syncState === 'syncing'} onClick={() => void runSync()}>
            {syncState === 'syncing' ? tr('Syncing…', '正在同步…') : tr('Sync now', '立即同步')}
          </button>}
          <div className="row"><span>{tr('Language', '界面语言')}</span><button className="text" type="button" onClick={toggleLang}>{lang === 'en' ? 'English (switch to 中文)' : '中文 (switch to English)'}</button></div>
          <div className="row"><span>DeepSeek</span><span>{signedConfig.ai ? tr('Connected', '已连接') : tr('Off', '未开启')}</span></div>
          <div className="row"><span>{tr('Web notifications', '网页通知')}</span><span>{signedConfig.pushKey ? tr('Available', '可开启') : tr('Off', '未开启')}</span></div>
          {signedConfig.pushKey && <button className="secondary" onClick={() => notificationSubscription(signedConfig.pushKey)
            .then(() => setNotice(tr('Notifications enabled.', '已开启提醒。'))).catch(error => setNotice(error.message))}>{tr('Enable notifications', '开启通知')}</button>}
          <button className="secondary" onClick={installApp}>{tr('Install web app', '安装网页 App')}</button>
          {installHelp && <Meta>{tr('On iPhone, open the Share menu in Safari and choose Add to Home Screen. On Android, open the browser menu and select Install app or Add to Home screen.', '在 iPhone Safari 的分享菜单选择「添加到主屏幕」，再从图标打开。在 Android 使用浏览器的「安装」或「添加到主屏幕」。')}</Meta>}
          {notice && <Meta>{notice}</Meta>}
          <button className="text" onClick={() => signOut().catch(error => setNotice(error.message))}>{tr('Sign out', '退出登录')}</button>
        </section>;
      } else if (page.type === 'guide') {
        screen = <section className="screen"><Top title={tr('How to capture photos', '如何拍照识别')} back={close} />
          <img className="guide-img" src={plate} alt={tr('Plate from above', '固定餐盘')} /><Meta>{tr('Capture the whole meal clearly from above.', '从上方把整份拍清楚。')}</Meta>
          <img className="guide-img" src={grip} alt={tr('Phone angle from the side', '用手握住手机')} /><Meta>{tr('For two angles, move the phone to the side while keeping the lens aimed at the same dish.', '双角度时，把手机移到一侧，镜头继续对着同一份食物。')}</Meta>
        </section>;
      }
      return <div key={page.key} hidden={index !== pages.length - 1}>{screen ?? <section className="screen"><Top title={tr('Entry details', '记录详情')} back={close} /><Meta>{tr('This entry is no longer available.', '这条记录已处理。')}</Meta></section>}</div>;
    })}
  </main>;
}
