import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Camera, ChevronRight, CircleEllipsis, Coffee, Droplet, PencilLine, Plus, Utensils } from 'lucide-react';
import { api, notificationSubscription } from './api.js';
import { deleteRecord, getLocal, localDay, recordsFor, saveRecord, setLocal } from './local.js';
import { amountUnit, intake, nutrients, recordItems, summarize } from '../shared/nutrition.js';
import { dailyAdvice, references as graphScales } from '../shared/advice.js';
import { Conversation } from './Conversation.jsx';
import { RecordEditor } from './RecordEditor.jsx';
import { builtInSkills, DrinkTag, PendingDrink, Skills, Supplement, supplementNames, WaterLog, WhatIf } from './JournalTools.jsx';
import { Amount, Meta, number, time, Top } from './ui.jsx';
import plate from '../../ios/FitTwinCaptureArt/plate.png';
import grip from '../../ios/FitTwinCaptureArt/grip.png';

const cardMetrics = ['protein', 'carbs', 'fat', 'sugar', 'fiber', 'sodium', 'caffeine'];
const labels = { protein: '蛋白质', carbs: '碳水', fat: '脂肪', sugar: '糖', fiber: '纤维', sodium: '钠', caffeine: '咖啡因' };

function Week({ day, entries, select }) {
  const start = new Date(day + 'T12:00:00');
  start.setDate(start.getDate() - start.getDay());
  return <div className="week" aria-label="本周记录">
    {['日', '一', '二', '三', '四', '五', '六'].map((label, i) => {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      const key = localDay(date);
      return <button key={key} aria-label={key} aria-pressed={day === key} disabled={key > localDay()} onClick={() => select(key)}>
        <span>{label}</span><strong>{date.getDate()}</strong><span className={entries.some(record => record.day === key && !record.pending) ? 'record-mark filled' : 'record-mark'} />
      </button>;
    })}
  </div>;
}

function Daily({ rows, showAdvice, showCaffeine, openWater, goal, weight }) {
  const summary = summarize(rows);
  const hasPartial = cardMetrics.some(key => summary[key].known < summary[key].total);
  return <>
    <section className="energy">
      <Meta>已记录热量</Meta>
      <div className="row"><div><strong>{summary.kcal.total ? number(summary.kcal.value) : '—'}</strong> 千卡</div>
        <Meta>{rows.filter(record => ['food', 'both', 'supplement'].includes(record.kind)).length} 笔食物 · {rows.filter(record => record.kind === 'drink').length} 笔饮品</Meta></div>
    </section>
    <section className="nutrition-card">
      <div className="row"><h3>每日营养摄入 {hasPartial && <small>· 含未录项</small>}</h3>
        <button className="text" onClick={showAdvice}>详情与建议 <ChevronRight size={15} /></button></div>
      <div className="nutrient-bars">{cardMetrics.map(key => {
        const metric = summary[key], unit = nutrients.find(entry => entry[0] === key)[2];
        const value = metric.total ? metric.value : null;
        const reference = key === 'protein' && weight > 0 ? Math.max(40, Math.round(weight / 5) * 5) : graphScales[key];
        const body = <><strong>{number(value)}</strong><b className="track"><i style={{ height: `${Math.min(100, (value ?? 0) * 100 / reference)}%` }} /></b><span>{labels[key]}</span><small>{unit}</small></>;
        return key === 'caffeine' ? <button key={key} className="bar" onClick={showCaffeine} aria-label="查看咖啡因记录">{body}</button> :
          <div key={key} className="bar">{body}</div>;
      })}</div>
      {summary.creatine.known > 0 && <div className="row"><span>肌酸</span><span>{number(summary.creatine.value)} g</span></div>}
      <p className="daily-tip">今日建议 · {dailyAdvice(summary, weight, goal)[0]}</p>
    </section>
    <section className="water-card">
      <div className="row"><h3>饮水</h3><button className="text" onClick={openWater}>查看记录 <ChevronRight size={15} /></button></div>
      <div className="row"><span><Droplet size={17} /> {number(summary.fluid.value)} mL</span>{goal > 0 && <Meta>目标 {number(goal)} mL</Meta>}</div>
      {goal > 0 && <progress aria-label="饮水进度" value={summary.fluid.value ?? 0} max={goal} />}
    </section>
  </>;
}

function Advice({ rows, close, caffeineOnly, settings, online }) {
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const total = summarize(rows);
  const byCaffeine = rows.flatMap(record => recordItems(record).map(item => ({ name: item.name, amount: intake(item).caffeine })))
    .filter(item => item.amount != null && item.amount > 0);
  const advice = dailyAdvice(total, settings.weight, settings.waterGoal);
  const facts = nutrients.filter(([key]) => total[key].known).map(([key, label, unit]) => ({
    id: key, text: `${label}，已记录 ${number(total[key].value)} ${unit}，覆盖 ${total[key].known}/${total[key].total} 项`,
  }));
  async function ask() {
    setBusy(true);
    setError('');
    try {
      const result = await api('/ask', { method: 'POST', body: {
        question: '请按这些当日已记录的营养小计给出一条容易执行的下一餐饮食建议，并说明缺项。', facts,
      } });
      setAnswer(result.answer);
    } catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="screen">
    <Top title={caffeineOnly ? '咖啡因' : '每日营养参考与建议'} back={close} backText="完成" />
    {caffeineOnly ? <>
      <h3>已记录 {total.caffeine.known ? number(total.caffeine.value) : '—'} mg</h3>
      {byCaffeine.map((item, i) => <div className="row" key={i}><span>{item.name}</span><span>{number(item.amount)} mg</span></div>)}
      <Meta>美国 FDA 给多数健康成年人的一般参考值是一天 400 mg。个体敏感度、药物和健康状况会影响适用范围。</Meta>
      <a href="https://www.fda.gov/consumers/consumer-updates/spilling-beans-how-much-caffeine-too-much" target="_blank" rel="noreferrer">FDA 咖啡因说明</a>
    </> : <>
      <section className="sheet stack"><h3>营养建议</h3>{advice.map(text => <p key={text}>{text}</p>)}</section>
      <section className="sheet stack"><h3>AI 下一餐建议</h3>
        <button className="secondary" disabled={!online || !facts.length || busy} onClick={ask}>发送当日小计并生成建议</button>
        {answer && <p className="note">{answer}</p>}{error && <p role="alert">{error}</p>}
      </section>
      {nutrients.map(([key, label, unit]) => <div className="record-edit-row row" key={key}>
        <span>{label}</span><span>{total[key].total ? number(total[key].value) : '—'} {unit} {total[key].known < total[key].total && <small>含未录项</small>}</span>
      </div>)}
      <Meta>优先补记份量未知、含量不清楚的项目。查看包装营养表时，核对每份和每 100 g 或每 100 mL 的口径。</Meta>
    </>}
  </section>;
}

function Details({ record, close, edit, ask, compare, remove, skills, quickTag }) {
  const [menu, setMenu] = useState(false);
  const [text, setText] = useState('');
  const photo = record.photos?.[0]?.data ?? record.photo;
  const total = summarize([record]);
  return <section className="screen">
    <Top title="餐食详情" back={close}
      action={<button className="icon" aria-label="餐食选项" aria-expanded={menu} onClick={() => setMenu(!menu)}><CircleEllipsis /></button>} />
    {menu && <div className="stack menu">
      <button onClick={edit}>修改名称、时间、照片或备注</button>
      <button onClick={() => ask(null, '', true)}>份量与标签</button>
      <button onClick={compare}>What If</button>
      {record.kind === 'drink' && <button onClick={quickTag}>存为常用饮品</button>}
      <button className="text" onClick={remove}>删除这笔记录</button>
    </div>}
    <h3>{record.name}</h3>
    <Meta>{record.day} {time(record.created)}</Meta>
    {photo && <img className="meal-preview" src={photo} alt={record.name} />}
    <div className="row"><span>已记录热量</span><span>{total.kcal.total ? number(total.kcal.value) : '—'} 千卡</span></div>
    {recordItems(record).map(item => <div className="record-edit-row stack" key={item.id}>
      <div className="row"><span>{item.name}</span><span>{number(item.consumed)} {amountUnit(item)}</span></div>
      {item.served > 0 && item.consumed != null && <progress max={item.served} value={item.consumed} aria-label={`实际食用量 ${number(item.consumed)} ${amountUnit(item)}`} />}
      {item.label && <Meta>包装标签 · 每 100 {item.label.basis}</Meta>}
    </div>)}
    {record.note && <p className="note">{record.note}</p>}
    <details>
      <summary>餐食明细</summary>
      {recordItems(record).filter(item => item.original).map(item => <p key={item.id}>原始估算 {item.original.name} · {number(item.original.served)} {amountUnit(item)}</p>)}
      {(record.portionHistory ?? []).map((update, i) => <p key={i}>{time(update.when)} · {update.name} · {number(update.amount)} {update.unit}</p>)}
      {(record.conversation ?? []).filter(turn => turn.saved).map(turn => <p key={turn.id}>{turn.answer}</p>)}
      <div className="chips">{skills.map(skill => <button key={skill.id} onClick={() => ask(skill)}>{skill.name}</button>)}</div>
    </details>
    <form className="chat-composer" onSubmit={event => { event.preventDefault(); ask(null, text.trim()); setText(''); }}>
      <label className="ask-field"><span className="sr-only">问 AI</span><input placeholder="问 AI" value={text} maxLength={600} onChange={e => setText(e.target.value)} /></label>
      <button className="primary">问 AI</button>
    </form>
  </section>;
}

function WaterEdit({ record, close, save, remove }) {
  const [clock, setClock] = useState(new Date(record.created).toTimeString().slice(0, 5));
  const current = recordItems(record)[0];
  const [ml, setMl] = useState(current.consumed ?? '');
  const [error, setError] = useState('');
  return <section className="screen">
    <Top title="修改饮水" back={close} />
    <Amount label="水量 (mL)" value={ml} onChange={setMl} />
    <label>时间<input type="time" value={clock} onChange={event => setClock(event.target.value)} /></label>
    <div className="chips"><button className="primary" disabled={!ml || Number(ml) <= 0 || Number(ml) > 100000 || !clock || new Date(record.day + 'T' + clock).getTime() > Date.now()} onClick={() =>
      save({ ...record, created: new Date(record.day + 'T' + clock).getTime(), items: [{ ...current, served: Number(ml), consumed: Number(ml) }] }).catch(issue => setError(issue.message))}>保存</button>
      <button className="text" onClick={remove}>删除这笔白水</button></div>
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}

export function Journal({ account, signOut, offline }) {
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
      else if (initialPending.current) setNotice('这条待确认饮品已处理，或保存在另一台设备。');
      initialPending.current = null;
      if (location.search) history.replaceState(null, '', '/');
    }).catch(() => { if (live) setNotice('无法打开本机日记。'); });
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
    if (confirm && !window.confirm(record.pending ? '删除这条待确认饮品？' : '删除这笔记录？')) return false;
    try {
      await deleteRecord(account, record.id);
      accountRecords.current = accountRecords.current.filter(value => value.id !== record.id);
      setRecords(accountRecords.current);
      if (record.pending && config.pushKey) await cancelPush(record).catch(() => {});
      return true;
    } catch { setNotice('记录未删除，请重试。'); return false; }
  }
  async function water(volume, note = '') {
    const id = crypto.randomUUID();
    await persist({ id, kind: 'water', name: '白水', day, created: Date.now(), note,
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
        <div className="row brand"><strong>FitTwin</strong><div className="row">
          <button className="text" onClick={() => push({ type: 'whatif' })}><ArrowLeftRight size={17} /> What If</button>
          <button className="icon" aria-expanded={menu === 'settings'} aria-label="更多设置" onClick={() => setMenu(menu === 'settings' ? null : 'settings')}><CircleEllipsis size={23} /></button>
        </div></div>
        {menu === 'settings' && <nav className="menu stack" aria-label="更多设置">
          <button onClick={() => push({ type: 'skills' })}>技能库</button>
          <button onClick={() => push({ type: 'settings' })}>连接与用量</button>
          <button onClick={() => push({ type: 'guide' })}>如何拍照识别</button>
        </nav>}
        <div className="row day-title"><h1><Utensils size={23} />饮食日志</h1>
          <input type="date" aria-label="选择日期" value={day} max={localDay()} onChange={e => selectDate(e.target.value)} /></div>
        <Week day={day} entries={records} select={selectDate} />
        {offline && <Meta>离线 · 手记和本机资料可以使用。</Meta>}
        <div className="quick-tags">
          <button className="text" onClick={() => push({ type: 'tag' })}><Plus size={18} />饮品标签</button>
          {Object.entries(supplementNames).map(([kind, [label]]) => <button key={kind} onClick={() => push({ type: 'sports', kind })}>{label}</button>)}
        </div>
      </header>
      {notice && <p role="status" className="feedback">{notice}</p>}
      {rows.some(record => record.pending) && <section className="pending-strip">
        <h3>待确认饮品</h3>
        {rows.filter(record => record.pending).map(record => <button className="row" key={record.id} onClick={() => showRecord(record)}><span>{record.name}</span><ChevronRight size={18} /></button>)}
      </section>}
      {draft && <button className="text" onClick={() => {
        const { data, ...entry } = draft;
        selectDate(entry.day); editor(entry.path, entry.kind, { ...entry, draft: data });
      }}><Camera size={17} />{draft.data.stage === 'result' ? '继续未保存的估算' : '继续上次拍摄'}</button>}
      <Daily rows={rows.filter(record => !record.pending)} showAdvice={() => push({ type: 'advice' })}
        showCaffeine={() => push({ type: 'advice', caffeineOnly: true })} openWater={() => push({ type: 'water' })} goal={settings.waterGoal} weight={settings.weight} />
      <section className="timeline">
        <div className="row"><h2>{day === localDay() ? '今天的记录' : '当天记录'}</h2><small>{rows.filter(record => !record.pending).length} 笔</small></div>
        {!rows.some(record => !record.pending) && <p className="muted empty">拍一张照片，或点「手记」输入。</p>}
        {rows.filter(record => !record.pending).map(record => {
          const photo = record.photos?.[0]?.data ?? record.photo;
          const total = summarize([record]);
          return <button key={record.id} className="entry" onClick={() => showRecord(record)}>
            <time>{time(record.created)}</time>
            {photo ? <img src={photo} alt="" /> : record.kind === 'water' ? <Droplet /> : record.kind === 'drink' ? <Coffee /> : <Utensils />}
            <span>{record.name}<small>{record.kind === 'drink' || record.kind === 'water'
              ? `${number(total.fluid.value)} mL` : recordItems(record).length > 1 ? `${recordItems(record).length} 项` : recordItems(record)[0].source === 'estimate' ? '拍照估算' : '手记'}</small></span>
            <span className="entry-value">{record.kind === 'water' ? `${number(total.fluid.value)} mL` : `${total.kcal.total ? number(total.kcal.value) : '—'} 千卡`}</span>
            <ChevronRight size={16} />
          </button>;
        })}
      </section>
      <div className="dock">
        {day !== localDay() && <Meta>补记到 {day}</Meta>}
        <div className="water-shortcuts">
          <span>白水</span>
          <button onClick={() => water(presetWater).catch(() => setNotice('饮水未保存，请重试。'))}>+{presetWater} mL</button>
          <button onClick={() => water(500).catch(() => setNotice('饮水未保存，请重试。'))}>+500 mL</button>
          {latestWater ? <button className="text" onClick={async () => { if (await forget(latestWater, false)) setRecentWater(null); }}>撤销</button> :
            <button className="text" onClick={() => push({ type: 'water' })}>自定</button>}
        </div>
        {menu === 'entry' && <nav className="menu stack" aria-label="手记或导入">
          <button onClick={() => editor('manual', 'food')}>手记食物</button>
          <button onClick={() => editor('manual', 'drink')}>手记饮品</button>
          <button onClick={() => editor('evidence', 'both')}>相册、订单或文字</button>
        </nav>}
        <nav className="dock-actions" aria-label="新增记录">
          <button onClick={() => editor('capture', 'food')}><Utensils size={20} />拍食物</button>
          <button onClick={() => editor('capture', 'drink')}><Coffee size={20} />拍饮品</button>
          <button className="dock-manual" aria-expanded={menu === 'entry'} onClick={() => setMenu(menu === 'entry' ? null : 'entry')}><PencilLine size={18} />手记</button>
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
            .catch(() => setNotice('草稿未能保存。'))}
          onTag={() => push({ type: 'tag' })}
          onSave={async next => {
            const permission = next.pending && signedConfig.pushKey ? notificationSubscription(signedConfig.pushKey).then(value => ({ value }), error => ({ error })) : null;
            await persist(next);
            if (draft?.id === entry.id) await changeDraft(null, entry);
            close();
            if (permission) {
              const result = await permission;
              if (result.error) setNotice('这条提醒未能设置。你仍可在餐记确认饮用量。');
              else await schedule(next, Promise.resolve(result.value)).catch(() => setNotice('这条提醒未能设置。你仍可在餐记确认饮用量。'));
            } else if (next.pending) setNotice('已加入待确认饮品。通知推送暂未开启。');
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
          <Top title="连接与用量" back={close} />
          <div className="row"><span>账号</span><span>{account}</span></div>
          <div className="row"><span>DeepSeek</span><span>{signedConfig.ai ? '已连接' : '未开启'}</span></div>
          {signedConfig.ai && <div className="row"><span>服务器今日用量</span><span>{signedConfig.callsUsed} / {signedConfig.dailyLimit} 次</span></div>}
          <div className="row"><span>网页通知</span><span>{signedConfig.pushKey ? '可开启' : '未开启'}</span></div>
          {signedConfig.pushKey && <button className="secondary" onClick={() => notificationSubscription(signedConfig.pushKey)
            .then(() => setNotice('已开启提醒。')).catch(error => setNotice(error.message))}>开启通知</button>}
          <button className="secondary" onClick={installApp}>安装网页 App</button>
          {installHelp && <Meta>在 iPhone Safari 的分享菜单选择「添加到主屏幕」，再从图标打开。在 Android 使用浏览器的「安装」或「添加到主屏幕」。</Meta>}
          {notice && <Meta>{notice}</Meta>}
          <button className="text" onClick={() => signOut().catch(error => setNotice(error.message))}>退出登录</button>
        </section>;
      } else if (page.type === 'guide') {
        screen = <section className="screen"><Top title="如何拍照识别" back={close} />
          <img className="guide-img" src={plate} alt="固定餐盘" /><Meta>从上方把整份拍清楚。</Meta>
          <img className="guide-img" src={grip} alt="用手握住手机" /><Meta>双角度时，把手机移到一侧，镜头继续对着同一份食物。</Meta>
        </section>;
      }
      return <div key={page.key} hidden={index !== pages.length - 1}>{screen ?? <section className="screen"><Top title="记录详情" back={close} /><Meta>这条记录已处理。</Meta></section>}</div>;
    })}
  </main>;
}
