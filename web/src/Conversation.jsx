import React, { useEffect, useRef, useState } from 'react';
import { Check, Send, Sparkles } from 'lucide-react';
import { amountUnit, fields, intake, nutrients, proposedChange, recordItems, summarize, validAmount } from '../shared/nutrition.js';
import { api } from './api.js';
import { localizeSkill, nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { ItemInputs } from './RecordEditor.jsx';
import { applyPortion, drinkPreset, journalContext, resolveAction, revisedRecord, supplementNames } from '../shared/journal-context.js';
import { getLocal, setLocal } from './local.js';
import { Disclosure, Meta, number, portionText, Sources, SupplementAmounts, Top } from './ui.jsx';

const savedTurns = record => record.conversation ?? [];
function lookup(question, record, today, lang, draft) {
  const zh = lang === 'zh';
  const q = question.trim().replace(/[？?。.]$/, '');
  const qLower = q.toLowerCase();
  const matches = pattern => pattern.test(q);
  if (matches(/^(?:帮我(?:查一下|看看)\s*)?(?:我)?今天(?:摄入了?|喝了|记录了?|有)?多少咖啡因$|^how much caffeine (did i log|today)( today)?$/i)) {
    if (!today.known) return zh ? '今天还没有咖啡因含量记录。' : 'No caffeine has been logged today.';
    const partial = today.known < today.total ? (zh ? '部分条目缺少含量。' : ' Some entries have missing values.') : '';
    return zh ? `今天已记录 ${number(today.value)} mg 咖啡因。${partial}` : `Logged ${number(today.value)} mg of caffeine today.${partial}`;
  }
  if (!record) return null;
  const metric = nutrients.find(([key]) => {
    const enName = nutrientLabel(key, 'en').toLowerCase();
    const zhName = nutrientLabel(key, 'zh');
    return q === zhName || q === `这餐有多少${zhName}` || q === `这餐${zhName}是多少` || q === `${zhName}是多少` || q === `这餐吃了多少${zhName}` ||
      qLower === enName || qLower === `how much ${enName}` || qLower === `how many ${enName}` || qLower === `how much ${enName} in this meal` || qLower === `how many ${enName} in this meal`;
  });
  if (metric && !record.pending) {
    const [key] = metric;
    const label = nutrientLabel(key, lang);
    const unit = nutrientUnit(key, lang);
    const value = summarize([record])[key];
    if (value.value == null || !value.total) {
      return zh ? `这餐还没有可计算的${label}记录。` : `No calculable ${label.toLowerCase()} recorded for this meal yet.`;
    }
    const partial = value.known < value.total ? (zh ? '部分食物缺少这个数值。' : ' Some items are missing this value.') : '';
    if (draft) return zh ? `这餐预览的${label}是 ${number(value.value)} ${unit}。${partial}`
      : `Meal preview ${label.toLowerCase()}: ${number(value.value)} ${unit}.${partial}`;
    return zh ? `这餐已记录${label} ${number(value.value)} ${unit}。${partial}` : `Recorded ${label.toLowerCase()} for this meal: ${number(value.value)} ${unit}.${partial}`;
  }
  const items = recordItems(record);
  if (items.length !== 1) return null;
  if (matches(/^(?:我)?(?:刚才|这次)?(?:实际)?(?:吃了|喝了)多少(?:克|毫升)?$|^how much did i (eat|drink)$/i)) {
    if (record.pending) return zh ? '这杯还没确认实际饮用量。你喝了多少毫升？'
      : 'The amount for this drink is still unconfirmed. How many mL did you drink?';
    return items[0].consumed == null && items[0].servingFraction == null
      ? (zh ? '这餐还没确认实际份量。' : 'Actual consumed portion has not been confirmed yet.')
      : (zh ? `目前是${portionText(items[0])}。` : `Current portion is ${portionText(items[0])}.`);
  }
  if (matches(/^(?:我)?(?:还)?剩(?:下|了)?多少(?:克|毫升)?$|^how much (?:is|was) left$/i)) {
    return record.pending || items[0].served == null || items[0].consumed == null
      ? (zh ? '这餐还缺整份或实际份量。' : 'Served or consumed portion is missing for this meal.')
      : (zh ? `日记里剩下 ${number(items[0].served - items[0].consumed)} ${amountUnit(items[0])}。` : `${number(items[0].served - items[0].consumed)} ${amountUnit(items[0])} left in this entry.`);
  }
  return null;
}

export function Conversation({ initial, today, config, save, back, skill: rawSkill, editPortion = false,
  account, view, day, rows, settings, onConfirmPending, onPreset, onLog, onEdit, draft = false, children }) {
  const { lang, tr } = useI18n();
  const skill = rawSkill ? localizeSkill(rawSkill, lang) : null;
  const [record, setRecord] = useState(initial ?? { conversation: [] });
  const [text, setText] = useState('');
  const [pending, setPending] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState(editPortion ? recordItems(initial).length === 1 ? 'edit' : 'items' : 'chat');
  const [editing, setEditing] = useState(editPortion ? recordItems(initial)[0] : null);
  const [prompts, setPrompts] = useState({});
  const [preview, setPreview] = useState(null);
  const [ready, setReady] = useState(!!initial);
  const inFlight = useRef(null);
  const latest = useRef(null);
  const inputRef = useRef(null);
  const storageKey = 'chat-' + view + '-' + day;
  const items = initial ? recordItems(record) : [];
  useEffect(() => {
    if (initial) return;
    let live = true;
    getLocal(account, storageKey).then(saved => {
      if (live && Array.isArray(saved?.turns)) setRecord({ conversation: saved.turns });
    }).catch(() => {}).finally(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [account, storageKey]);
  useEffect(() => () => inFlight.current?.abort(), []);
  useEffect(() => {
    if (!editPortion && (preview || pending || savedTurns(record).length)) latest.current?.scrollIntoView({ block: 'nearest' });
  }, [preview, pending, record]);
  async function update(next) {
    if (initial) await save(next);
    else await setLocal(account, storageKey, { turns: next.conversation.slice(-24) }).catch(() =>
      setError(tr('This conversation is only available while it’s open.', '这次对话仅在当前页面保留。')));
    setRecord(next);
  }
  function context() {
    const data = journalContext({ records: rows, settings, day, current: initial ? record : null, view,
      draft, pendingItems: preview?.items ?? [] });
    if (skill) data.facts = data.facts.filter(f => f.id === 'note' || f.id.startsWith('item-'));
    return data;
  }
  function append(question, reply, next = record) {
    const turn = { ...reply, task: skill?.id, question, revision: next.revision, id: crypto.randomUUID(), date: Date.now() };
    return update({ ...next, conversation: [...savedTurns(next), turn] });
  }
  function propose(next, question) {
    setPreview({ ...next, question });
    setText('');
  }
  async function ask(value) {
    const q = (skill ? skill.name : value).trim();
    if (!ready || busy || saving || inFlight.current || !q || (skill && skill.fields.some(field => field.required && !prompts[field.id]?.trim()))) return;
    setError('');
    const current = preview?.items ?? items;
    if (!skill && current.length === 1) {
      const item = current[0];
      const change = preview?.type === 'preset' ? null : proposedChange(q, item);
      if (change) {
        propose(preview ? { ...preview, items: [change] } : { type: 'update', items: [change] }, q);
        return;
      }
      if (item.kind === 'drink' && /^(?:把这杯)?(?:设为常用|存为常用饮品|存为常用|保存标签|save (?:as )?(?:a )?(?:drink )?(?:shortcut|preset))[。!.]?$/i.test(q)) {
        propose({ type: 'preset', items: [drinkPreset(item)] }, q);
        return;
      }
    }
    const direct = !skill && !preview ? lookup(q, initial ? record : null, today, lang, draft) : null;
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    setPending(q);
    setText('');
    try {
      if (!direct && !config.questions) throw new Error(tr('AI is offline. Saved portions and local edits are available.', 'AI 暂不可用，仍可查已记份量、修改记录。'));
      const { facts, byId } = context();
      const history = savedTurns(record).filter(turn => turn.contextual && turn.task === skill?.id &&
        (turn.revision ?? '') === (record.revision ?? '')).slice(-4).map(({ question, answer }) => ({ question, answer }));
      const reply = direct ? { answer: direct, ids: [], contextual: true } : await api('/ask', {
        method: 'POST', signal: controller.signal, body: { question: q, facts, history, scope: initial ? 'meal' : 'day',
          ...(skill ? { skill: JSON.stringify({ instruction: skill.instruction, fields: prompts }) } : {}) },
      });
      if (controller.signal.aborted) return;
      if (reply.change || reply.action) {
        const next = await resolveAction(reply, byId, (kind, note) => api('/estimate', {
          method: 'POST', signal: controller.signal, body: { kind, note, source: 'text' },
        }), settings, lang);
        if (controller.signal.aborted) return;
        if (!next) throw new Error(tr('Which item and portion do you mean?', '请说一下具体是哪一项、多少份。'));
        if (next.target?.origin === 'proposal') {
          if (preview.type === 'preset') {
            const target = next.items[0];
            propose({ type: 'log', items: [target] }, q);
            return;
          }
          const item = next.items[0];
          propose({ ...preview, items: preview.items.map(old => old.id === item.id ? item : old) }, q);
        } else propose(next, q);
        return;
      }
      if (reply.needsSupplementDetails && preview?.items.some(item => item.kind === 'supplement')) setPreview(null);
      const evidence = reply.ids?.map(id => facts.find(fact => fact.id === id)?.text).filter(Boolean);
      await append(q, { ...reply, evidence });
    } catch (issue) { if (!controller.signal.aborted) { setError(issue.message); setText(q); } }
    finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) { setBusy(false); setPending(''); }
    }
  }
  function prepare(item) {
    if (!item.name?.trim() || (item.served != null && !validAmount(item.served)) ||
        (item.consumed != null && !validAmount(item.consumed)) ||
        (item.gramsPerUnit != null && !validAmount(item.gramsPerUnit)) ||
        (item.kind !== 'supplement' && item.served != null && item.consumed != null && item.consumed > item.served)) {
      setError(tr('Check the item name and consumed amount.', '请核对名称和实际份量。'));
      return;
    }
    const before = items.find(current => current.id === item.id);
    const corrected = before && item.name !== before.name && before.original && item.name !== before.original.name
      ? { ...item, nutrition: {}, source: 'manual', fixedCaffeine: null } : item;
    propose({ type: 'update', items: [corrected] }, tr('Portion & label', '份量与标签'));
    setMode('chat');
    setError('');
  }
  const supplement = preview?.type === 'log' && preview.items.length === 1 && preview.items[0].kind === 'supplement'
    ? preview.items[0] : null;
  const supplementValues = supplement && intake(supplement);
  const portionOnly = supplement && fields.every(([key]) => supplementValues[key] == null);
  const invalidSupplement = supplement && (!supplement.name.trim() || !validAmount(supplement.consumed) ||
    supplement.consumed <= 0 || supplement.consumed > 100 || !validAmount(supplement.served) || supplement.served <= 0 ||
    (supplement.gramsPerUnit != null && !validAmount(supplement.gramsPerUnit)));
  async function confirm(type) {
    if (busy || saving || invalidSupplement) return;
    setSaving(true); setError('');
    const item = preview.items[0];
    try {
      let message;
      let revised = record;
      if (type === 'preset') {
        await onPreset(item);
        message = tr(`Added ${item.name} to My drinks. Tap it to log one.`, `已把${item.name}存到常用饮品，点一下就能记一杯。`);
      } else if (type === 'log') {
        await onLog(preview.items);
        message = tr(`Logged ${preview.items.map(i => i.name).join(', ')}.`, `已记录${preview.items.map(i => i.name).join('、')}。`);
      } else {
        message = tr(`Updated ${item.name} to ${portionText(item)}.`, `已把${item.name}改为${portionText(item)}。`);
        if (preview.target?.origin === 'saved') {
          await onEdit(preview.target.row, item);
        } else {
          revised = revisedRecord(record, item);
          if (!revised) throw new Error(tr('This item is no longer available.', '当前记录里找不到这项。'));
          if (record.pending) { await onConfirmPending(revised); return; }
          if (draft) { await update(revised); back(); return; }
        }
      }
      setPreview(type === 'preset' && preview.type === 'log' ? { ...preview, shortcutSaved: true } : null);
      await append(preview.question, { answer: message, contextual: true }, revised);
    } catch (issue) { setError(issue.message); }
    finally { setSaving(false); }
  }
  const turns = savedTurns(record).filter(turn => turn.task === skill?.id);
  const drinkOnly = items.length === 1 && ['drink', 'water'].includes(items[0].kind);
  const [sports, sportsUnit] = supplementNames[view]?.[lang] ?? [];
  const examples = initial ? [drinkOnly ? tr('I drank half', '我只喝了半杯') : tr('I ate half', '我只吃了一半'),
    tr('How does this affect my day?', '对我今天的饮食有什么影响？'),
    ...(drinkOnly && items[0].kind === 'drink' ? [tr('Save as preset', '存为常用饮品')] : [])] :
    view === 'day' ? [tr('What could I eat next?', '下一餐吃什么？'), tr('What if I lift tonight?', '如果今晚练力量呢？'), tr('Plan tomorrow’s meals', '明天怎么吃？')] :
    view === 'food' ? [tr('What could I eat next?', '下一餐吃什么？'), tr('How are my calories and protein today?', '今天热量和蛋白质够吗？')] :
    view === 'drink' ? [tr('How much caffeine did I log today?', '今天摄入了多少咖啡因？'), tr('Suggest a lower-sugar drink', '推荐一杯低糖饮品')] :
    view === 'water' ? [tr('How is my hydration today?', '今天的饮水量怎么样？')] :
    sports ? [tr(`How should I pair ${sports} with training?`, `${sports}和训练怎么搭配？`)] : [];
  const templates = initial ? [
    { label: tr('Fix food or recipe…', '更正食物或做法…'), fill: tr('Actually this was ', '其实这个是 ') },
  ] : view === 'food' ? [
    { label: tr('Log food by text…', '文字记一餐…'), fill: tr('Log ', '帮我记 ') },
  ] : view === 'drink' ? [
    { label: tr('Log a drink…', '文字记饮品…'), fill: tr('Log ', '帮我记 ') },
    { label: tr('Save shortcut…', '存常用饮品…'), fill: tr('Save shortcut: ', '帮我存为常用饮品：') },
  ] : view === 'water' ? [
    { label: tr('Log water (mL)…', '记饮水 (mL)…'), fill: tr('Log 300 mL of water', '帮我记 300 mL 白水') },
    { label: tr('Save drink shortcut…', '存常用饮品…'), fill: tr('Save shortcut: ', '帮我存为常用饮品：') },
  ] : sports ? [
    { label: tr(`Log ${sports}…`, `记一${sportsUnit}${sports}…`), fill: tr(`Log 1 ${sportsUnit} of ${sports}`, `帮我记 1 ${sportsUnit}${sports}`) },
    { label: tr('Look up a product…', '查产品营养…'), fill: tr('Look up nutrition for ', '帮我查一下 ') },
  ] : [
    { label: tr('Log missed food…', '补记漏掉的食物…'), fill: tr('Log ', '帮我记 ') },
  ];
  const fillTemplate = value => {
    setText(value);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(value.length, value.length);
    });
  };
  const hint = initial ? (drinkOnly ? tr('I only drank half', '我只喝了半杯') :
    items.length === 1 ? tr('I only ate half', '我只吃了一半') :
      tr(`I only ate half the ${items[0]?.name ?? 'rice'}`, `${items[0]?.name ?? '米饭'}我只吃了一半`)) :
    sports ? tr(`Log one ${sportsUnit} of ${sports}`, `帮我记一${sportsUnit}${sports}`) :
    view === 'water' ? tr('Log 300 mL of water', '帮我记 300 毫升白水') :
    view === 'day' ? tr('I trained tonight. What else could I eat?', '今晚练完力量，还能吃点什么？') :
    view === 'food' ? tr('Log a bowl of rice and two eggs', '帮我记一碗米饭和两个鸡蛋') :
    tr('Save a large Luckin Americano as a shortcut', '帮我把瑞幸大杯美式存为常用饮品');
  const labels = { update: record.pending ? tr('Confirm drink', '确认饮用量') : draft ? tr('Apply to preview', '应用到预览') : tr('Confirm change', '确认修改'),
    preset: tr('Save shortcut', '存为常用饮品'), log: tr('Save to journal', '保存到日志') };
  const title = skill ? skill.name : <span className="ask-head-title"><Sparkles size={16} className="ask-head-icon" aria-hidden="true" />{view === 'day' ? tr('Daily advice · Ask AI', '今日建议 · Ask AI') : 'Ask AI'}</span>;
  return <section className="screen conversation">
    <Top title={title}
      back={back} backDisabled={saving} backText={tr('Close', '关闭')} />
    {children}
    {initial && <h3>{record.name}</h3>}
    {!initial && !children && <Meta>{day} · {sports ?? (view === 'food' ? tr('Food', '食物') : view === 'water' ? tr('Water', '饮水') : tr('Drinks & training', '饮品与训练补给'))}</Meta>}
    {skill && <><Meta>{skill.purpose}</Meta><Disclosure title={tr('Meal facts sent for this run', '本次会发送的餐食记录')}><ul>{context().facts.map(fact => <li key={fact.id}>{fact.text}</li>)}</ul></Disclosure></>}
    {!skill && mode === 'items' && <div className="stack">
      {items.map(item => <button className="secondary" key={item.id} onClick={() => { setEditing(item); setMode('edit'); }}>{item.name}</button>)}
    </div>}
    {!skill && mode === 'edit' && editing && <div className="sheet stack">
      <ItemInputs item={editing} change={setEditing} />
      {editing.original && <div className="chips">
        <button onClick={() => setEditing({
          ...applyPortion({ ...editing, served: editing.original.served }, { kind: 'fraction', value: 1 }),
        })}>{tr('Reset portion', '清除份量修改')}</button>
        <button onClick={() => setEditing({ ...editing, name: editing.original.name, nutrition: editing.original.nutrition,
          nutritionBasis: editing.original.served, source: 'estimate' })}>{tr('Restore original food', '恢复原始食物名称')}</button>
      </div>}
      {editing.label && <button className="text" onClick={() => setEditing({ ...editing, label: null })}>{tr('Remove nutrition label', '移除包装标签')}</button>}
      <div className="chips"><button onClick={() => setMode('chat')}>{tr('Cancel', '取消')}</button><button className="primary" onClick={() => prepare(editing)}>{tr('Preview', '预览')}</button></div>
    </div>}
    {mode === 'chat' && !skill && !preview && !turns.length && !pending && <div className="ask-welcome">
      <Meta>{tr('Ask questions, log entries in plain words, or adjust portions.', '可以直接提问、一句话记饮食，或随时改份量。')}</Meta>
      <div className="chips prompts">
        {examples.map(q => <button key={q} disabled={!ready || busy || saving} onClick={() => ask(q)}>{q}</button>)}
        {templates.map(tpl => <button key={tpl.label} type="button" className="template-chip" disabled={!ready || busy || saving} onClick={() => fillTemplate(tpl.fill)}>{tpl.label}</button>)}
      </div>
    </div>}
    <div className="chat-log" aria-live="polite">
      {turns.map(turn => <div key={turn.id} className="chat-turn">
        <div className="bubble user-message">{turn.question}</div>
        <div className="bubble ai-message">{turn.answer}
          {turn.sources?.length > 0 && <><Meta>{tr('Web sources', '网页来源')}</Meta><Sources links={turn.sources} /></>}
        </div>
        {turn.evidence?.length > 0 && <Disclosure title={tr('Journal facts', '记录依据')}><ul>{turn.evidence.map((fact, i) => <li key={i}>{fact}</li>)}</ul></Disclosure>}
        {initial && <button className="text" disabled={busy || saving} onClick={() => update({ ...record, conversation: savedTurns(record).map(value => value.id === turn.id ? { ...value, saved: !value.saved } : value) })
          .catch(() => setError(tr('Could not save note. Try again.', '笔记未保存，请重试。')))}>{turn.saved ? tr('Remove saved note', '取消保存笔记') : tr('Save note', '保存笔记')}</button>}
      </div>)}
      {pending && <div className="chat-turn"><p className="bubble user-message">{pending}</p><Meta>{tr('Preparing an answer…', '正在处理…')}</Meta></div>}
    </div>
    {preview && <div className="sheet stack proposal">
      <p className="bubble user-message">{preview.question}</p>
      {preview.items.map(item => {
        const { kcal, caffeine } = intake(item);
        return <div className="stack" key={item.id}>
          <h3>{item.name} · {portionText(item)}</h3>
          {item.referenceRecipe && <Meta>{tr('Recommended order', '官网推荐点单')} · {item.referenceRecipe}</Meta>}
          {kcal != null && <Meta>{tr('Energy', '热量')} {number(kcal)} {nutrientUnit('kcal', lang)}</Meta>}
          {item.kind === 'supplement' && <SupplementAmounts item={item} />}
          {item.kind === 'drink' && caffeine != null && <Meta>{tr('Caffeine', '咖啡因')} {number(caffeine)} mg</Meta>}
          {item.kind === 'drink' && item.consumed == null && <Meta>{tr('Volume unknown', '容量未知')}</Meta>}
          {item.sources?.length > 0 && <><Meta>{tr('Web sources', '网页来源')}</Meta><Sources links={item.sources} /></>}
        </div>;
      })}
      {supplement && <Disclosure title={tr('Edit portion & nutrition', '补填份量和营养')}>
        <ItemInputs item={supplement} fixedServing change={item => {
          if (!busy && !saving) setPreview(current => ({ ...current, items: [item] }));
        }} />
      </Disclosure>}
      {preview.type === 'preset' && <Meta>{tr('This creates a one-drink button in Drinks and Water.', '会在饮品和饮水页创建一键记录按钮。')}</Meta>}
      {preview.uncertainties?.[0] && <Meta>{preview.uncertainties[0]}</Meta>}
      <button className="primary" disabled={busy || saving || invalidSupplement} onClick={() => confirm(preview.type)}>
        <Check size={17} />{portionOnly ? tr('Save portion only', '只记录份量')
          : preview.type === 'preset' && preview.items[0].referenceRecipe
            ? tr('Save this order as a shortcut', '按此规格存为常用') : labels[preview.type]}
      </button>
      <div className="row"><button className="text" disabled={busy || saving} onClick={() => setPreview(null)}>{tr('Discard', '放弃')}</button>
        {preview.type === 'log' && !preview.shortcutSaved && preview.items.length === 1 && preview.items[0].kind === 'drink' &&
          <button className="text" disabled={busy || saving} onClick={() => confirm('preset')}>{labels.preset}</button>}
      </div>
    </div>}
    <div ref={latest} className="chat-end" />
    {mode === 'chat' && <form className="chat-composer" onSubmit={e => { e.preventDefault(); void ask(text); }}>
      {error && <p className="error" role="alert">{error}</p>}
      {skill ? <>
        {skill.fields.map(field => <label key={field.id}>{field.label}<input required={field.required} maxLength={200} placeholder={field.placeholder} value={prompts[field.id] ?? ''} onChange={e => setPrompts({ ...prompts, [field.id]: e.target.value })} /></label>)}
        <button className="primary" disabled={busy || !config.questions}>{tr('Run skill', '运行技能')}</button>
      </> : <>
        {!config.questions && <Meta>{tr('Online AI is unavailable.', '联网问答暂不可用。')}</Meta>}
        <label className="ask-field"><span className="sr-only">Ask AI</span><textarea ref={inputRef} rows={2} placeholder={preview ? tr('Ask or correct this preview', '继续问，或说说哪里要改') : hint} maxLength={600} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && text.trim()) {
            e.preventDefault();
            void ask(text);
          }
        }} /></label>
        <div className="row">{initial && !preview ? <button type="button" className="text" disabled={busy} onClick={() => {
          if (items.length === 1) { setEditing(items[0]); setMode('edit'); }
          else setMode('items');
        }}>{tr('Edit manually', '手动修改')}</button> : <span />}
          <button className="primary ai-send" disabled={!ready || busy || saving || !text.trim()}><Send size={17} />{tr('Send', '发送')}</button></div>
      </>}
    </form>}
    {error && mode !== 'chat' && <p className="error" role="alert">{error}</p>}
  </section>;
}
