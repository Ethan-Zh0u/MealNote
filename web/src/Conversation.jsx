import React, { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { amountUnit, intake, nutrients, proposedChange, recordItems, summarize, validAmount } from '../shared/nutrition.js';
import { api } from './api.js';
import { ItemInputs } from './RecordEditor.jsx';
import { Meta, number, Top } from './ui.jsx';

const savedTurns = record => record.conversation ?? [];
function factsFor(record) {
  const items = recordItems(record);
  const facts = items.map((item, index) => {
    const values = intake(item);
    const nutrition = nutrients.filter(([key]) => values[key] != null)
      .map(([key, label, unit]) => `${label} ${number(values[key])} ${unit}`).join('，');
    const original = item.original?.served != null ? `，原始估算 ${number(item.original.served)} ${amountUnit(item)}` : '';
    return {
      id: `item-${index + 1}`,
      text: `${item.name}，整份 ${number(item.served)} ${amountUnit(item)}，实际 ${number(item.consumed)} ${amountUnit(item)}${original}。${nutrition || '营养未记录。'}`,
    };
  });
  if (record.note?.trim()) facts.push({ id: 'note', text: record.note.slice(0, 600) });
  return facts;
}

function lookup(question, record, today) {
  const q = question.trim().replace(/[？?。.]$/, '');
  const matches = (pattern) => pattern.test(q);
  const summary = summarize([record]);
  if (matches(/^(?:我)?今天(?:摄入|喝了|记录了|有)?多少咖啡因$|^how much caffeine (did i log|today)( today)?$/i)) {
    return today.known ? `今天已记录 ${number(today.value)} mg 咖啡因。${today.known < today.total ? '部分条目缺少含量。' : ''}` : '今天还没有咖啡因含量记录。';
  }
  const metric = nutrients.find(([, name]) =>
    q === name || q === `这餐有多少${name}` || q === `这餐${name}是多少` || q === `${name}是多少` || q === `这餐吃了多少${name}`);
  if (metric) {
    const [key, label, unit] = metric;
    const value = summary[key];
    return value.value == null || !value.total ? `这餐还没有可计算的${label}记录。` :
      `这餐已记录${label} ${number(value.value)} ${unit}。${value.known < value.total ? '部分食物缺少这个数值。' : ''}`;
  }
  const items = recordItems(record);
  if (items.length !== 1) return null;
  if (matches(/^(?:我)?(?:实际)?(?:吃了|喝了)多少(?:克|毫升)?$|^how much did i (eat|drink)$/i)) {
    return items[0].consumed == null ? '这餐还没确认实际份量。' :
      `日记记下了 ${number(items[0].consumed)} ${amountUnit(items[0])}。`;
  }
  if (matches(/^(?:我)?(?:还)?剩(?:下|了)?多少(?:克|毫升)?$|^how much (?:is|was) left$/i)) {
    return items[0].served == null || items[0].consumed == null ? '这餐还缺整份或实际份量。' :
      `日记里剩下 ${number(items[0].served - items[0].consumed)} ${amountUnit(items[0])}。`;
  }
  return null;
}

export function Conversation({ initial, today, config, save, back, skill, initialText = '', editPortion = false }) {
  const [record, setRecord] = useState(initial);
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState(editPortion ? recordItems(initial).length === 1 ? 'edit' : 'items' : 'chat');
  const [editing, setEditing] = useState(editPortion ? recordItems(initial)[0] : null);
  const [prompts, setPrompts] = useState({});
  const [preview, setPreview] = useState(null);
  const inFlight = useRef(null);
  useEffect(() => () => inFlight.current?.abort(), []);
  async function update(next) {
    await save(next);
    setRecord(next);
  }
  const items = recordItems(record);
  const facts = factsFor(record);
  async function ask(event) {
    event.preventDefault();
    const q = (skill ? skill.name : text).trim();
    if (busy || !q || (skill && skill.fields.some(field => field.required && !prompts[field.id]?.trim()))) return;
    setError('');
    const proposal = !skill && items.length === 1 && proposedChange(q, items[0]);
    if (proposal) { setPreview({ item: proposal, question: q }); setText(''); return; }
    const direct = skill ? null : lookup(q, record, today);
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    try {
      if (!direct && !config.questions) throw new Error('联网问答未开启。你仍可以查询已记录的营养，或改份量和标签。');
      const history = savedTurns(record).filter(turn => turn.contextual && (turn.revision ?? '') === (record.revision ?? '')).slice(-4)
        .map(({ question, answer }) => ({ question, answer }));
      const reply = direct ? { answer: direct, ids: [], contextual: true } : await api('/ask', {
        method: 'POST', signal: controller.signal, body: { question: q, facts, history,
          ...(skill ? { skill: JSON.stringify({ instruction: skill.instruction, fields: prompts }) } : {}) },
      });
      if (controller.signal.aborted) return;
      await update({ ...record, conversation: [...savedTurns(record), { ...reply, task: skill?.id, question: q, revision: record.revision, id: crypto.randomUUID(), saved: false, date: Date.now() }] });
      setText('');
    } catch (issue) { if (!controller.signal.aborted) setError(issue.message); }
    finally { if (inFlight.current === controller) setBusy(false); }
  }
  function prepare(item) {
    if (!item.name?.trim() || (item.served != null && !validAmount(item.served)) ||
        (item.consumed != null && !validAmount(item.consumed)) ||
        (item.kind !== 'supplement' && item.served != null && item.consumed != null && item.consumed > item.served)) {
      setError('请核对名称和实际份量。');
      return;
    }
    // Correcting the identified food invalidates the old estimated nutrient values.
    const before = items.find(current => current.id === item.id);
    const corrected = before && item.name !== before.name && before.original && item.name !== before.original.name
      ? { ...item, nutrition: {}, source: 'manual', fixedCaffeine: null } : item;
    setPreview({ item: corrected, question: '份量与标签' });
    setMode('chat');
    setError('');
  }
  async function saveChange() {
    try {
      const item = preview.item;
      const nextItems = items.map(current => current.id === item.id ? item : current);
      await update({ ...record, name: items.length === 1 ? item.name : record.name,
        items: nextItems, revision: crypto.randomUUID(),
        portionHistory: [...(record.portionHistory ?? []), { when: Date.now(), name: item.name, amount: item.consumed, unit: amountUnit(item) }],
      });
      setPreview(null);
    } catch { setError('修改未保存，请重试。'); }
  }
  const turns = savedTurns(record).filter(turn => skill ? turn.task === skill.id : !turn.task);
  return <section className="screen conversation">
    <Top title={skill ? skill.name : '问 AI'} back={back} backText="关闭" />
    <h3>{record.name}</h3>
    {skill && <><Meta>{skill.purpose}</Meta><details><summary>本次会发送的餐食记录</summary><ul>{facts.map(fact => <li key={fact.id}>{fact.text}</li>)}</ul></details></>}
    {!skill && mode === 'items' && <div className="stack">
      {items.map(item => <button className="secondary" key={item.id} onClick={() => { setEditing(item); setMode('edit'); }}>{item.name}</button>)}
    </div>}
    {!skill && mode === 'edit' && editing && <div className="sheet stack">
      <ItemInputs item={editing} change={setEditing} />
      {editing.original && <div className="chips">
        <button onClick={() => setEditing({ ...editing, served: editing.original.served, consumed: editing.original.served })}>清除份量修改</button>
        <button onClick={() => setEditing({ ...editing, name: editing.original.name, nutrition: editing.original.nutrition, source: 'estimate' })}>恢复原始食物名称</button>
      </div>}
      {editing.label && <button className="text" onClick={() => setEditing({ ...editing, label: null })}>移除包装标签</button>}
      <div className="chips"><button onClick={() => setMode('chat')}>取消</button><button className="primary" onClick={() => prepare(editing)}>预览</button></div>
    </div>}
    <div className="chat-log" aria-live="polite">
      {turns.map(turn => <div key={turn.id} className="chat-turn">
        <div className="bubble user-message">{turn.question}</div>
        <div className="bubble ai-message">{turn.answer}</div>
        {turn.ids?.length > 0 && <details><summary>依据</summary><ul>{turn.ids.map(id => <li key={id}>{facts.find(fact => fact.id === id)?.text ?? id}</li>)}</ul></details>}
        <button className="text" onClick={() => update({ ...record, conversation: savedTurns(record).map(value => value.id === turn.id ? { ...value, saved: !value.saved } : value) })
          .catch(() => setError('笔记未保存，请重试。'))}>{turn.saved ? '取消保存笔记' : '保存笔记'}</button>
      </div>)}
      {busy && <Meta>正在核对这餐…</Meta>}
    </div>
    {preview && <div className="sheet stack" aria-label="份量修改预览">
      <h3>确认更新</h3>
      <p>{preview.item.name} · {number(preview.item.consumed)} {amountUnit(preview.item)}</p>
      <Meta>按当前份量计算 {number(intake(preview.item).kcal)} 千卡。</Meta>
      <div className="chips"><button onClick={() => setPreview(null)}>放弃</button><button className="primary" onClick={saveChange}>保存修改</button></div>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    {mode === 'chat' && !preview && <form className="chat-composer" onSubmit={ask}>
      {skill ? <>
        {skill.fields.map(field => <label key={field.id}>{field.label}<input required={field.required} maxLength={200} placeholder={field.placeholder} value={prompts[field.id] ?? ''} onChange={e => setPrompts({ ...prompts, [field.id]: e.target.value })} /></label>)}
        <button className="primary" disabled={busy || !config.questions}>运行技能</button>
      </> : <>
        <label className="ask-field"><span className="sr-only">问 AI</span><textarea placeholder="问这餐，或输入「我吃了 150 克」" maxLength={600} value={text} onChange={e => setText(e.target.value)} /></label>
        <div className="row"><button type="button" className="text" onClick={() => {
          if (items.length === 1) { setEditing(items[0]); setMode('edit'); }
          else setMode('items');
        }}>份量与标签</button>
          <button className="primary" disabled={busy || !text.trim()}><Send size={17} />发送</button></div>
      </>}
    </form>}
  </section>;
}
