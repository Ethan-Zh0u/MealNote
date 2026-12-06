import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, CalendarDays, Camera, ChevronRight, CircleEllipsis, Coffee, Droplet, PencilLine, Plus, Utensils } from 'lucide-react';
import { api, notificationSubscription } from './api.js';
import { localizeSkill, nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { deleteRecord, getLocal, localDay, recordsFor, saveRecord, setLocal } from './local.js';
import { amountUnit, intake, nutrients, recordItems, summarize } from '../shared/nutrition.js';
import { dailyAdvice, references as graphScales } from '../shared/advice.js';
import { Conversation } from './Conversation.jsx';
import { RecordEditor } from './RecordEditor.jsx';
import { builtInSkills, DrinkTag, PendingDrink, Skills, Supplement, supplementNames, WaterLog, WhatIf } from './JournalTools.jsx';
import { Amount, Meta, number, PortionRuler, time, Top, useCalibrated } from './ui.jsx';
import plate from './assets/plate.png';
import grip from './assets/grip.png';

const cardMetrics = ['protein', 'carbs', 'fat', 'sugar', 'fiber', 'sodium', 'caffeine'];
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

function Daily({ rows, showAdvice, showCaffeine, openWater, goal, weight }) {
  const { lang, tr } = useI18n();
  const summary = summarize(rows);
  const hasPartial = cardMetrics.some(key => summary[key].known < summary[key].total);
  const foodCount = rows.filter(record => ['food', 'both', 'supplement'].includes(record.kind)).length;
  const drinkCount = rows.filter(record => record.kind === 'drink').length;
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
      <div className="row"><h3>{tr('Daily nutrition', '每日营养摄入')} {hasPartial && <small>{tr('· partial', '· 含未录项')}</small>}</h3>
        <button className="text" onClick={showAdvice}>{tr('Details & tips', '详情与建议')} <ChevronRight size={15} /></button></div>
      <div className="nutrient-bars">{cardMetrics.map(key => {
        const metric = summary[key], unit = nutrientUnit(key, lang);
        const value = metric.total ? metric.value : null;
        const reference = key === 'protein' && weight > 0 ? Math.max(40, Math.round(weight / 5) * 5) : graphScales[key];
        const body = <><strong>{number(value)}</strong><b className="track"><i style={{ height: `${Math.min(100, (value ?? 0) * 100 / reference)}%` }} /></b><span>{nutrientLabel(key, lang)}</span><small>{unit}</small></>;
        return key === 'caffeine' ? <button key={key} className="bar" onClick={showCaffeine} aria-label={tr('View caffeine log', '查看咖啡因记录')}>{body}</button> :
          <div key={key} className="bar">{body}</div>;
      })}</div>
      {summary.creatine.known > 0 && <div className="row creatine-row"><span>{nutrientLabel('creatine', lang)}</span><span>{number(summary.creatine.value)} g</span></div>}
      <p className="daily-tip">{tr('Today', '今日建议')} · {dailyAdvice(summary, weight, goal, lang)[0]}</p>
    </section>
    <section className="water-card">
      <div className="row"><h3>{tr('Water', '饮水')}</h3><button className="text" onClick={openWater}>{tr('View log', '查看记录')} <ChevronRight size={15} /></button></div>
      <div className="row"><span><Droplet size={17} /> {number(summary.fluid.value)} mL</span>{goal > 0 && <Meta>{tr(`Goal ${number(goal)} mL`, `目标 ${number(goal)} mL`)}</Meta>}</div>
      {goal > 0 && <progress aria-label={tr('Water progress', '饮水进度')} value={summary.fluid.value ?? 0} max={goal} />}
    </section>
  </>;
}

function Advice({ rows, close, caffeineOnly, settings, online }) {
  const { lang, tr } = useI18n();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const total = summarize(rows);
  const byCaffeine = rows.flatMap(record => recordItems(record).map(item => ({ name: item.name, amount: intake(item).caffeine })))
    .filter(item => item.amount != null && item.amount > 0);
  const advice = dailyAdvice(total, settings.weight, settings.waterGoal, lang);
  const facts = nutrients.filter(([key]) => total[key].known).map(([key]) => ({
    id: key,
    text: tr(
      `${nutrientLabel(key, 'en')}: ${number(total[key].value)} ${nutrientUnit(key, 'en')}, covering ${total[key].known}/${total[key].total} items`,
      `${nutrientLabel(key, 'zh')}，已记录 ${number(total[key].value)} ${nutrientUnit(key, 'zh')}，覆盖 ${total[key].known}/${total[key].total} 项`,
    ),
  }));
  async function ask() {
    setBusy(true);
    setError('');
    try {
      const result = await api('/ask', { method: 'POST', body: {
        question: tr(
          'Based on these recorded daily nutrient totals, give one practical suggestion for the next meal and note any missing items.',
          '请按这些当日已记录的营养小计给出一条容易执行的下一餐饮食建议，并说明缺项。',
        ),
        facts,
      } });
      setAnswer(result.answer);
    } catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="screen">
    <Top title={caffeineOnly ? tr('Caffeine', '咖啡因') : tr('Daily nutrition & tips', '每日营养参考与建议')} back={close} backText={tr('Done', '完成')} />
    {caffeineOnly ? <>
      <h3>{tr(`Recorded ${total.caffeine.known ? number(total.caffeine.value) : '—'} mg`, `已记录 ${total.caffeine.known ? number(total.caffeine.value) : '—'} mg`)}</h3>
      {byCaffeine.map((item, i) => <div className="row" key={i}><span>{item.name}</span><span>{number(item.amount)} mg</span></div>)}
      <Meta>{tr('The U.S. FDA cites 400 mg/day as a general reference for most healthy adults. Sensitivity, medications, and health conditions vary by person.', '美国 FDA 给多数健康成年人的一般参考值是一天 400 mg。个体敏感度、药物和健康状况会影响适用范围。')}</Meta>
      <a href="https://www.fda.gov/consumers/consumer-updates/spilling-beans-how-much-caffeine-too-much" target="_blank" rel="noreferrer">{tr('FDA caffeine overview', 'FDA 咖啡因说明')}</a>
    </> : <>
      <section className="sheet stack"><h3>{tr('Daily tips', '营养建议')}</h3>{advice.map(text => <p key={text}>{text}</p>)}</section>
      <section className="sheet stack"><h3>{tr('AI next-meal suggestion', 'AI 下一餐建议')}</h3>
        <button className="secondary" disabled={!online || !facts.length || busy} onClick={ask}>{tr('Send daily totals for a suggestion', '发送当日小计并生成建议')}</button>
        {answer && <p className="note">{answer}</p>}{error && <p role="alert">{error}</p>}
      </section>
      {nutrients.map(([key]) => <div className="record-edit-row row" key={key}>
        <span>{nutrientLabel(key, lang)}</span><span>{total[key].total ? number(total[key].value) : '—'} {nutrientUnit(key, lang)} {total[key].known < total[key].total && <small>{tr('partial', '含未录项')}</small>}</span>
      </div>)}
      <Meta>{tr('Fill in missing portions or unknown nutrient values first. When reading package labels, check whether numbers are per serving or per 100 g / 100 mL.', '优先补记份量未知、含量不清楚的项目。查看包装营养表时，核对每份和每 100 g 或每 100 mL 的口径。')}</Meta>
    </>}
  </section>;
}

function Details({ record, close, edit, ask, compare, remove, skills, quickTag }) {
  const { lang, tr } = useI18n();
  const [menu, setMenu] = useState(false);
  const [text, setText] = useState('');
  const photo = record.photos?.[0]?.data ?? record.photo;
  const total = summarize([record]);
  return <section className="screen conversation">
    <Top title={tr('Meal details', '餐食详情')} back={close}
      action={<button className="icon" aria-label={tr('Meal options', '餐食选项')} aria-expanded={menu} onClick={() => setMenu(!menu)}><CircleEllipsis /></button>} />
    {menu && <div className="stack menu">
      <button onClick={edit}>{tr('Edit name, time, photo, or note', '修改名称、时间、照片或备注')}</button>
      <button onClick={() => ask(null, '', true)}>{tr('Portion & label', '份量与标签')}</button>
      <button onClick={compare}>What If</button>
      {record.kind === 'drink' && <button onClick={quickTag}>{tr('Save as drink preset', '存为常用饮品')}</button>}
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
      <div className="row"><span>{item.name}</span>{!(item.served > 0) && <span>{number(item.consumed)} {amountUnit(item)}</span>}</div>
      <PortionRuler served={item.served} original={item.original?.served ?? null} consumed={item.consumed} unit={amountUnit(item)} />
      {item.label && <Meta>{tr(`Nutrition label · per 100 ${item.label.basis}`, `包装标签 · 每 100 ${item.label.basis}`)}</Meta>}
    </div>)}
    {record.note && <p className="note">{record.note}</p>}
    <details>
      <summary>{tr('Meal breakdown', '餐食明细')}</summary>
      {recordItems(record).filter(item => item.original).map(item => <p key={item.id}>{tr(`Original estimate ${item.original.name} · ${number(item.original.served)} ${amountUnit(item)}`, `原始估算 ${item.original.name} · ${number(item.original.served)} ${amountUnit(item)}`)}</p>)}
      {(record.portionHistory ?? []).map((update, i) => <p key={i}>{time(update.when)} · {update.name} · {number(update.amount)} {update.unit}</p>)}
      {(record.conversation ?? []).filter(turn => turn.saved).map(turn => <p key={turn.id}>{turn.answer}</p>)}
      <div className="chips">{skills.map(raw => {
        const skill = localizeSkill(raw, lang);
        return <button key={skill.id} onClick={() => ask(raw)}>{skill.name}</button>;
      })}</div>
    </details>
    <form className="chat-composer" onSubmit={event => { event.preventDefault(); ask(null, text.trim()); setText(''); }}>
      <label className="ask-field"><span className="sr-only">{tr('Ask AI', '问 AI')}</span><input placeholder={tr('Ask AI', '问 AI')} value={text} maxLength={600} onChange={e => setText(e.target.value)} /></label>
      <button className="primary">{tr('Ask AI', '问 AI')}</button>
    </form>
  </section>;
}

function WaterEdit({ record, close, save, remove }) {
  const { tr } = useI18n();
  const [clock, setClock] = useState(new Date(record.created).toTimeString().slice(0, 5));
  const current = recordItems(record)[0];
  const [ml, setMl] = useState(current.consumed ?? '');
  const [error, setError] = useState('');
  return <section className="screen">
    <Top title={tr('Edit water', '修改饮水')} back={close} />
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
  const [menu, setMenu] = useState(null);
  const [recentWater, setRecentWater] = useState(null);
  const [installHelp, setInstallHelp] = useState(false);
  const push = useCallback(page => {
    setMenu(null);
    if (page.type === 'settings' && !offline) api('/config').then(setConfig).catch(() => {});
    setPages(current => [...current, { ...page, key: crypto.randomUUID() }]);
  }, [offline]);
  const close = useCallback(() => setPages(current => current.slice(0, -1)), []);
  const accountRecords = useRef(records);
  const rows = records.filter(record => record.day === day).sort((a, b) => b.created - a.created);
  const todayCaffeine = summarize(records.filter(record => record.day === localDay())).caffeine;
  const signedConfig = offline ? {} : config;
  const skills = [...builtInSkills, ...(settings.skills ?? [])];

  useEffect(() => {
    let live = true;
    Promise.all([recordsFor(account), getLocal(account, 'settings'), getLocal(account, 'draft')]).then(([entries, profile, pendingDraft]) => {
      if (!live) return;
      const restored = entries.map(entry => ({
        ...entry, items: recordItems(entry).map((item, i) => ({ ...item, id: item.id ?? `${entry.id}-${i}` })),
      }));
      accountRecords.current = restored;
      setRecords(restored); setSettings(profile ?? {}); setDraft(pendingDraft ?? null);
      const current = entries.find(record => record.id === initialPending.current && record.pending);
      if (current) push({ type: 'pending', id: current.id });
      else if (initialPending.current) setNotice(tr('This pending drink was already handled or saved on another device.', '这条待确认饮品已处理，或保存在另一台设备。'));
      initialPending.current = null;
      if (location.search) history.replaceState(null, '', '/');
    }).catch(() => { if (live) setNotice(tr('Could not open the local journal.', '无法打开本机日记。')); });
    const capture = event => { event.preventDefault(); setInstall(event); };
    window.addEventListener('beforeinstallprompt', capture);
    return () => { live = false; window.removeEventListener('beforeinstallprompt', capture); };
  }, [account]);
  useEffect(() => {
    if (!offline) api('/config').then(setConfig).catch(() => {});
  }, [offline]);
  useEffect(() => { window.scrollTo(0, 0); }, [pages.length]);

  async function changeSettings(next) {
    await setLocal(account, 'settings', next);
    setSettings(next);
  }
  async function changeDraft(next, entry) {
    const payload = next && { ...entry, day: entry.day ?? day, data: next };
    await setLocal(account, 'draft', payload);
    setDraft(payload);
  }
  async function persist(record) {
    const next = { ...record, account, day: record.day ?? day };
    await saveRecord(next);
    accountRecords.current = [...accountRecords.current.filter(value => value.id !== next.id), next];
    setRecords(accountRecords.current);
  }
  async function forget(record, confirm = true) {
    if (confirm && !window.confirm(record.pending ? tr('Delete this pending drink?', '删除这条待确认饮品？') : tr('Delete this entry?', '删除这笔记录？'))) return false;
    try {
      await deleteRecord(account, record.id);
      accountRecords.current = accountRecords.current.filter(value => value.id !== record.id);
      setRecords(accountRecords.current);
      if (record.pending && config.pushKey) await cancelPush(record).catch(() => {});
      return true;
    } catch { setNotice(tr('Could not delete entry. Try again.', '记录未删除，请重试。')); return false; }
  }
  async function water(volume, note = '') {
    const id = crypto.randomUUID();
    await persist({ id, kind: 'water', name: tr('Water', '白水'), day, created: Date.now(), note,
      served: volume, consumed: volume, nutrition: Object.fromEntries(nutrients.map(([key]) => [key, 0])) });
    setRecentWater(id);
  }
  function selectDate(value) { if (value && value <= localDay()) { setDay(value); setRecentWater(null); } }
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
  function remember(record) {
    const copy = recordItems(record)[0];
    push({ type: 'tag', seed: { ...copy, id: crypto.randomUUID() } });
  }
  async function installApp() {
    if (!install) { setInstallHelp(true); return; }
    await install.prompt(); setInstall(null);
  }
  const latestWater = rows.find(record => record.id === recentWater);
  const presetWater = settings.customWater && settings.customWater !== 500 ? settings.customWater : 250;

  return <main className="journal">
    <div hidden={pages.length > 0}>
      <header>
        <div className="row brand"><strong className="wordmark">FitTwin</strong><div className="row brand-actions">
          <button className="text" type="button" onClick={toggleLang} aria-label={tr('Switch to Chinese', '切换到英文')}>{lang === 'en' ? '中文' : 'EN'}</button>
          <button className="text" onClick={() => push({ type: 'whatif' })}><ArrowLeftRight size={16} /> What If</button>
          <button className="icon" aria-expanded={menu === 'settings'} aria-label={tr('More settings', '更多设置')} onClick={() => setMenu(menu === 'settings' ? null : 'settings')}><CircleEllipsis size={22} /></button>
        </div></div>
        {menu === 'settings' && <nav className="menu stack" aria-label={tr('More settings', '更多设置')}>
          <button onClick={() => push({ type: 'skills' })}>{tr('Skill library', '技能库')}</button>
          <button onClick={() => push({ type: 'settings' })}>{tr('Connection & usage', '连接与用量')}</button>
          <button onClick={() => push({ type: 'guide' })}>{tr('How to capture photos', '如何拍照识别')}</button>
        </nav>}
        <div className="row day-title"><h1><Utensils size={22} />{tr('Food Journal', '饮食日志')}</h1>
          <label className="date-chip"><span>{dayLabel(day, lang)}</span><CalendarDays size={16} />
            <input type="date" aria-label={tr('Select date', '选择日期')} value={day} max={localDay()} onChange={e => selectDate(e.target.value)} /></label></div>
        <Week day={day} entries={records} select={selectDate} />
        {offline && <Meta>{tr('Offline · manual logging and local entries are available.', '离线 · 手记和本机资料可以使用。')}</Meta>}
        <div className="quick-tags">
          <button className="text" onClick={() => push({ type: 'tag' })}><Plus size={17} />{tr('Drink preset', '饮品标签')}</button>
          {Object.entries(supplementNames).map(([kind, names]) => <button key={kind} onClick={() => push({ type: 'sports', kind })}>{names[lang][0]}</button>)}
        </div>
      </header>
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
        <Daily rows={rows.filter(record => !record.pending)} showAdvice={() => push({ type: 'advice' })}
          showCaffeine={() => push({ type: 'advice', caffeineOnly: true })} openWater={() => push({ type: 'water' })} goal={settings.waterGoal} weight={settings.weight} />
        <section className="timeline">
          <div className="row timeline-head"><h2>{day === localDay() ? tr("Today's entries", '今天的记录') : tr('Entries', '当天记录')}</h2><small>{tr(`${rows.filter(record => !record.pending).length}`, `${rows.filter(record => !record.pending).length} 笔`)}</small></div>
          <div className="timeline-list">
            {!rows.some(record => !record.pending) && <div className="empty"><img src={plate} alt="" /><p>{tr('Snap a photo or tap Manual to log a meal.', '拍一张照片，或点「手记」输入。')}</p></div>}
            {rows.filter(record => !record.pending).map(record => {
              const photo = record.photos?.[0]?.data ?? record.photo;
              const total = summarize([record]);
              return <button key={record.id} className="entry" onClick={() => showRecord(record)}>
                <time>{time(record.created)}</time>
                <span className="entry-mark">{photo ? <img src={photo} alt="" /> : record.kind === 'water' ? <Droplet /> : record.kind === 'drink' ? <Coffee /> : <Utensils />}</span>
                <span className="entry-text">{record.name}<small>{record.kind === 'drink' || record.kind === 'water'
                  ? `${number(total.fluid.value)} mL` : recordItems(record).length > 1 ? tr(`${recordItems(record).length} items`, `${recordItems(record).length} 项`) : recordItems(record)[0].source === 'estimate' ? tr('Photo estimate', '拍照估算') : tr('Manual', '手记')}</small></span>
                <span className="entry-value">{record.kind === 'water' ? `${number(total.fluid.value)} mL` : `${total.kcal.total ? number(total.kcal.value) : '—'} ${nutrientUnit('kcal', lang)}`}</span>
                <ChevronRight size={16} />
              </button>;
            })}
          </div>
        </section>
      </div>
      <div className="dock">
        {day !== localDay() && <Meta>{tr(`Logging to ${day}`, `补记到 ${day}`)}</Meta>}
        <div className="water-shortcuts">
          <span>{tr('Water', '白水')}</span>
          <button onClick={() => water(presetWater).catch(() => setNotice(tr('Could not save water. Try again.', '饮水未保存，请重试。')))}>+{presetWater} mL</button>
          <button onClick={() => water(500).catch(() => setNotice(tr('Could not save water. Try again.', '饮水未保存，请重试。')))}>+500 mL</button>
          {latestWater ? <button className="text" onClick={async () => { if (await forget(latestWater, false)) setRecentWater(null); }}>{tr('Undo', '撤销')}</button> :
            <button className="text" onClick={() => push({ type: 'water' })}>{tr('Custom', '自定')}</button>}
        </div>
        {menu === 'entry' && <nav className="menu stack" aria-label={tr('Manual or import', '手记或导入')}>
          <button onClick={() => editor('manual', 'food')}>{tr('Log food manually', '手记食物')}</button>
          <button onClick={() => editor('manual', 'drink')}>{tr('Log drink manually', '手记饮品')}</button>
          <button onClick={() => editor('evidence', 'both')}>{tr('Library, order, or text', '相册、订单或文字')}</button>
        </nav>}
        <nav className="dock-actions" aria-label={tr('Add entry', '新增记录')}>
          <button className="dock-snap" onClick={() => editor('capture', 'food')}><Camera size={20} />{tr('Snap food', '拍食物')}</button>
          <button onClick={() => editor('capture', 'drink')}><Coffee size={20} />{tr('Snap drink', '拍饮品')}</button>
          <button className="dock-manual" aria-expanded={menu === 'entry'} onClick={() => setMenu(menu === 'entry' ? null : 'entry')}><PencilLine size={18} />{tr('Manual', '手记')}</button>
        </nav>
      </div>
    </div>
    {pages.map((page, index) => {
      const record = records.find(value => value.id === page.id);
      let screen;
      if (page.type === 'editor') {
        const { entry } = page;
        screen = <RecordEditor entry={entry} day={entry.day} config={signedConfig} tags={settings.tags ?? []} onClose={close}
          onDraft={value => changeDraft(value, { path: entry.path, kind: entry.kind, id: entry.id, day: entry.day })
            .catch(() => setNotice(tr('Could not save draft.', '草稿未能保存。')))}
          onTag={() => push({ type: 'tag' })}
          onSave={async next => {
            const permission = next.pending && signedConfig.pushKey ? notificationSubscription(signedConfig.pushKey).then(value => ({ value }), error => ({ error })) : null;
            await persist(next);
            if (draft?.id === entry.id) await changeDraft(null, entry);
            close();
            if (permission) {
              const result = await permission;
              if (result.error) setNotice(tr('Could not schedule reminder. You can still confirm the drink in your journal.', '这条提醒未能设置。你仍可在餐记确认饮用量。'));
              else await schedule(next, Promise.resolve(result.value)).catch(() => setNotice(tr('Could not schedule reminder. You can still confirm the drink in your journal.', '这条提醒未能设置。你仍可在餐记确认饮用量。')));
            } else if (next.pending) setNotice(tr('Saved to Pending drinks. Push notifications are off.', '已加入待确认饮品。通知推送暂未开启。'));
          }}
          onAsk={(preview, apply) => push({ type: 'ask', preview, apply })}
          onWhatIf={preview => push({ type: 'whatif', preview })}
        />;
      } else if (page.type === 'pending' && record) {
        screen = <PendingDrink record={record} close={close} compare={() => push({ type: 'whatif', preview: record })}
          confirm={async next => { await persist(next); if (record.remindAt) await cancelPush(record).catch(() => {}); close(); }}
          postpone={async () => { await schedule(record); close(); }}
          cancel={async () => { await cancelPush(record); await persist({ ...record, remindAt: null }); }}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if (page.type === 'details' && record) {
        screen = <Details record={record} close={close} skills={skills}
          edit={() => editor('edit', record.kind === 'drink' ? 'drink' : 'food', { record, day: record.day })}
          ask={(skill, question, editPortion) => push({ type: 'ask', id: record.id, skill, question, editPortion })}
          compare={() => push({ type: 'whatif', id: record.id })} quickTag={() => remember(record)}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if (page.type === 'ask' && (page.preview || record)) {
        screen = <Conversation initial={record ?? page.preview} today={todayCaffeine} config={signedConfig} skill={page.skill}
          initialText={page.question} editPortion={page.editPortion} back={close}
          save={async next => { if (page.apply) page.apply(next); else await persist(next); }} />;
      } else if (page.type === 'water') {
        screen = <WaterLog records={rows} settings={settings} config={signedConfig} back={close} onAdd={water}
          onSettings={changeSettings} onEdit={showRecord} onDrink={() => editor('manual', 'drink')} />;
      } else if (page.type === 'water-edit' && record) {
        screen = <WaterEdit record={record} close={close} save={async next => { await persist(next); close(); }}
          remove={async () => { if (await forget(record)) close(); }} />;
      } else if (page.type === 'sports') {
        screen = <Supplement config={signedConfig} kind={page.kind} preset={settings.sports?.[page.kind]} back={close}
          remember={value => changeSettings({ ...settings, sports: { ...settings.sports, [page.kind]: value } })}
          save={async item => {
            await persist({ id: crypto.randomUUID(), day, created: Date.now(), kind: 'supplement', name: item.name, items: [item] });
            close();
          }} />;
      } else if (page.type === 'tag') {
        screen = <DrinkTag seed={page.seed} config={signedConfig} back={close}
          onSave={async item => { await changeSettings({ ...settings, tags: [...(settings.tags ?? []).filter(tag => tag.id !== item.id), item] }); close(); }} />;
      } else if (page.type === 'skills') {
        screen = <Skills custom={settings.skills ?? []} close={close} save={value => changeSettings({ ...settings, skills: value })} />;
      } else if (page.type === 'advice') {
        screen = <Advice rows={rows.filter(value => !value.pending)} close={close} caffeineOnly={page.caffeineOnly} settings={settings} online={signedConfig.questions} />;
      } else if (page.type === 'whatif') {
        screen = <WhatIf records={rows} day={day} recent={records.filter(value => value.day < day && !value.pending && value.kind !== 'water' && recordItems(value).some(item => item.consumed != null)).sort((a, b) => b.created - a.created).slice(0, 6)} preview={page.preview} selected={page.id} back={close} />;
      } else if (page.type === 'settings') {
        screen = <section className="screen">
          <Top title={tr('Connection & usage', '连接与用量')} back={close} />
          <div className="row"><span>{tr('Account', '账号')}</span><span>{account}</span></div>
          <div className="row"><span>{tr('Language', '界面语言')}</span><button className="text" type="button" onClick={toggleLang}>{lang === 'en' ? 'English (switch to 中文)' : '中文 (switch to English)'}</button></div>
          <div className="row"><span>DeepSeek</span><span>{signedConfig.ai ? tr('Connected', '已连接') : tr('Off', '未开启')}</span></div>
          {signedConfig.ai && <div className="row"><span>{tr("Today's server calls", '服务器今日用量')}</span><span>{signedConfig.callsUsed} / {signedConfig.dailyLimit}</span></div>}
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
