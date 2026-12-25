import React from 'react';
import { ArrowUp, Camera, ChevronRight, Plus, ScanLine } from 'lucide-react';
import { amountUnit, intake, nutrients, recordItems, summarize, validAmount } from '../shared/nutrition.js';
import { nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { AskMark } from './AskMark.jsx';
import { proposalSummary } from './MealProposal.jsx';
import { Disclosure, Meta, number, portionText, Sources, time } from './ui.jsx';

// Only compact day summaries have this fixed vocabulary. Keep names, notes
// and text from the user out of these replacements.
function summaryZh(body) {
  return body.replace(/\.$/, '').replace('no saved entries', '暂无记录')
    .replace('date, kcal, protein g, caffeine mg, fluid mL, plain water mL [known/total], ? unknown. ',
      '日期、热量（千卡）、蛋白质（g）、咖啡因（mg）、总液体（mL）、白水（mL）。方括号内为已知项数/总项数，? 表示未知。')
    .replaceAll('entries without nutrition totals', '未填写营养数据')
    .replace(/\[(\d+\/\d+) known\]/g, '（$1 项已知）')
    .replace(/(\d+) entr(?:y|ies)/g, '$1 条记录')
    .replaceAll(' kcal', ' 千卡').replaceAll('protein ', '蛋白质 ')
    .replaceAll('caffeine ', '咖啡因 ').replaceAll('fluid ', '总液体 ')
    .replaceAll('plain water ', '其中白水 ').replaceAll(', ', '，').replaceAll('; ', '。');
}

export function formatFactForUser(fact, lang, target, excludesCurrent = false) {
  if (!fact?.text || fact.id==='review-impact') return null;
  const zh = lang === 'zh';
  const { id, text } = fact;
  if (id === 'active-task' || id.startsWith('supplement-preset-') || id === 'view' || id === 'device-time' || id === 'shortcuts' || id.startsWith('web-source-')) return null;
  if (id === 'water-goal') {
    const ml = text.match(/(\d+)\s*mL/)?.[1];
    return ml ? (zh ? `每日饮水参考目标：${ml} mL（以白水为主）` : `Hydration target: ${ml} mL (primarily plain water)`) : null;
  }
  if (id === 'user-weight') {
    const kg = text.match(/(\d+(?:\.\d+)?)\s*kg/)?.[1];
    return kg ? (zh ? `体重设置：${kg} kg` : `Body weight: ${kg} kg`) : null;
  }
  if (id === 'kcal-goal') {
    const kcal = text.match(/(\d+(?:\.\d+)?)\s*kcal/)?.[1];
    return kcal ? (zh ? `每日热量目标：${kcal} 千卡` : `Daily calorie target: ${kcal} kcal`) : null;
  }
  if (id === 'protein-goal') {
    const g = text.match(/(\d+(?:\.\d+)?)\s*g/)?.[1];
    return g ? (zh ? `每日蛋白质目标：${g} g` : `Daily protein target: ${g} g`) : null;
  }
  if (id === 'journal-day') {
    const date = text.match(/(\d{4}-\d{2}-\d{2})/)?.[1];
    const historical = text.includes('historical');
    return date
      ? (zh ? `查看日期：${date}${historical ? '（历史记录）' : ''}` : `Selected date: ${date}${historical ? ' (historical)' : ''}`)
      : null;
  }
  if (id === 'today-totals') {
    const body = text.replace(/^Actual today \(([^)]+)\) recorded summary:\s*/i, '');
    return zh ? '今天已记 · ' + summaryZh(body) : 'Today · ' + body;
  }
  if (id === 'recent-7d') {
    const body = text.replace(/^Recent 7-day summary[^:]*:\s*/i, '');
    return zh ? '近 7 天有记录的日期 · ' + summaryZh(body) : 'Days logged in the last week · ' + body;
  }
  if (id === 'day-totals' || id === 'focus-totals') {
    const title = id === 'focus-totals' ? (zh ? '所选记录合计' : 'Selected entries') :
      excludesCurrent ? (zh ? '当日其他记录' : 'Other entries that day') : (zh ? '当日汇总' : 'Day totals');
    const picks = [];
    for (const [key, , unit] of nutrients) {
      const m = text.match(new RegExp(`\\b${key}: (\\d+(?:\\.\\d+)?) ${unit} \\((\\d+)/(\\d+) counted items`));
      if (!m) continue;
      const coverage = m[2] === m[3] ? '' : (zh ? `（${m[2]}/${m[3]} 项）` : ` (${m[2]}/${m[3]} items)`);
      const name = zh && key === 'fluid' ? '总液体' : nutrientLabel(key, lang);
      picks.push(name + ' ' + m[1] + ' ' + nutrientUnit(key, lang) + coverage);
    }
    const water = text.match(/plain water ([\d.]+) mL/);
    if (water && Number(water[1]) > 0) picks.push((zh ? '其中白水 ' : 'Of which water ') + water[1] + ' mL');
    return title + ' · ' + (picks.length ? picks.join(' · ') : zh ? '暂无合计' : 'No totals available');
  }
  if (id.startsWith('focus-foods-')) return (zh ? '所选记录' : 'Selected entries') + ' · ' + text;
  if (id.startsWith('day-foods-')) {
    return (zh ? '当日已记项目：' : 'Logged items: ') + text;
  }
  if (id.startsWith('item-')) {
    if (!target) return null;
    // Read the actual item. A period inside "87.5 mL" is not a sentence break.
    const { item, row, origin } = target;
    const values = row?.pending ? intake(item, item.served ?? null) : intake(item);
    const portion = row?.pending ? (zh ? '饮用量待确认' : 'Amount pending') : portionText(item, lang);
    const total = item.served != null && item.served !== item.consumed && item.kind !== 'supplement'
      ? (zh ? '整份 ' : 'Full portion ') + number(item.served) + ' ' + amountUnit(item) : '';
    const metrics = data => nutrients.filter(([key]) => validAmount(data?.[key]))
      .map(([key]) => nutrientLabel(key, lang) + ' ' + number(data[key]) + ' ' + nutrientUnit(key, lang));
    const source = origin === 'proposal' ? (zh ? '待核对' : 'In review') : row?.created && time(row);
    const label = item.label && text.includes('Label on this entry per 100')
      ? [(zh ? '每 100 ' : 'Per 100 ') + item.label.basis, ...metrics(item.label.values)] : [];
    return [source, item.name, total, portion, row?.pending && (zh ? '整份营养' : 'Full portion nutrition'),
      ...metrics(values), ...label].filter(Boolean).join(' · ');
  }
  if (id === 'note') return (zh ? '备注 · ' : 'Note · ') + text;
  if (id === 'day-including-current') {
    const body = text.replace(/^Full saved day including this entry:\s*/i, '');
    return zh ? '含本餐的当日合计 · ' + summaryZh(body) : 'Day including this entry · ' + body;
  }
  return text;
}

function answerLine(text) {
  return text.split(/(\d[\d,]*(?:\.\d+)?\s*(?:千卡|毫升|毫克|克|mL|kcal|mg|g)(?![a-z]))/gi).map((part, i) => i % 2 ?
    <span className="measured" key={i}>{part}</span> : part);
}

function FormattedAnswer({ text, todayDay }) {
  const { tr } = useI18n();
  const prefix = todayDay + ' · ';
  const raw = String(text ?? '');
  const display = raw.startsWith(prefix) ? tr('Today · ', '今天 · ') + raw.slice(prefix.length) : raw;
  const blocks = display.split(/\n+/).map(line => line.trim()).filter(Boolean);
  if (blocks.length <= 1) return <p>{answerLine(display)}</p>;
  const groups = [];
  for (const line of blocks) {
    const isBullet = /^[-•·]\s+/.test(line);
    const content = isBullet ? line.replace(/^[-•·]\s+/, '') : line;
    const prev = groups[groups.length - 1];
    if (isBullet && prev?.type === 'list') prev.items.push(content);
    else if (isBullet) groups.push({ type: 'list', items: [content] });
    else groups.push({ type: 'p', text: content });
  }
  return <div className="bubble-lines">
    {groups.map((group, idx) => group.type === 'list'
      ? <ul key={idx} className="bubble-list">{group.items.map((item, j) => <li key={j}>{answerLine(item)}</li>)}</ul>
      : <p key={idx}>{answerLine(group.text)}</p>)}
  </div>;
}

// A pending question keeps its key, handwriting and avatar as it becomes a
// reply, an editable proposal and finally a saved entry. Past turns stay still.
export function ChatTurn({ question, original, status, recent, anchor, children, actions }) {
  const { tr } = useI18n();
  const proposed = status === 'preview';
  const waiting = status === 'thinking';
  const saved = status === 'saved';
  const variant = proposed ? 'proposal-heading' : waiting ? 'ask-waiting' : saved ? 'ai-message saved-reply' : 'ai-message';
  return <article ref={anchor} className={'chat-turn' + (proposed ? ' proposal' : '')} data-new={recent}>
    <p className="bubble user-message">
      {original && original !== question && <small>{original}</small>}{question}
    </p>
    <div className={'reply-line ' + variant} role={waiting ? 'status' : undefined}>
      <AskMark state={status} />
      {waiting ? <span>{tr('Thinking…', '正在思考…')}</span> : <div className="reply-body">{children}</div>}
    </div>
    {actions}
  </article>;
}

export function ContextStrip({ record, day, todayDay, lang, tr }) {
  const items = recordItems(record);
  const total = summarize([record]);
  const isHistorical = Boolean(todayDay && day !== todayDay);
  const parts = [];
  if (items.length === 1) {
    const item = items[0];
    if (record.pending && item.served > 0) parts.push(tr('Cup size ', '整杯 ') + number(item.served) + ' mL');
    parts.push(record.pending ? tr('Amount unconfirmed', '饮用量待确认') : portionText(item, lang));
    if (total.kcal.known) parts.push(`${number(total.kcal.value)} ${nutrientUnit('kcal', lang)}`);
    if (item.kind === 'drink' && !record.pending) {
      const caf = intake(item).caffeine;
      parts.push(caf != null ? `${tr('Caffeine', '咖啡因')} ${number(caf)} mg` : tr('Caffeine not logged', '咖啡因未记录'));
    } else if (total.protein.known) {
      parts.push(`${nutrientLabel('protein', lang)} ${number(total.protein.value)} g`);
    }
  } else {
    parts.push(tr(`${items.length} items`, `${items.length} 项`));
    if (total.kcal.known) parts.push(`${number(total.kcal.value)} ${nutrientUnit('kcal', lang)}`);
    if (total.protein.known) parts.push(`${nutrientLabel('protein', lang)} ${number(total.protein.value)} g`);
  }
  return <div className="context-strip">
    {isHistorical && <span className="tier-badge tone-reference">{tr(`Past · ${day}`, `历史记录 · ${day}`)}</span>}
    <span className="muted">{parts.join(' · ')}</span>
  </div>;
}

export function SkillFacts({ data }) {
  const { lang, tr } = useI18n();
  return <Disclosure title={tr('Meal facts sent for this run', '本次会发送的餐食记录')}>
    <ul>{data.facts.map(fact => <li key={fact.id}>{formatFactForUser(fact, lang, data.byId.get(fact.id)) ?? fact.text}</li>)}</ul>
  </Disclosure>;
}

// All message states are siblings with the same turn ID. Keep the active
// review above follow-up answers and leave only the latest suggestions live.
export function ChatThread({ turns, opened, todayDay, allRecords, onOpenEntry, pending, choices,
  preview, proposalTop, disabled, canCapture, finishDrink, onNote, ask, selectChoice, cancelChoice, children }) {
  const { lang, tr } = useI18n();
  const previewAnchor = preview
    ? Math.min(preview.afterTurnIndex ?? turns.length, turns.length)
    : turns.length;
  // Several corrections can refer to one saved entry. Keep the conversation,
  // but give that entry only one link and never present its old total as current.
  const latest = new Map();
  turns.forEach((turn, i) => { if (turn.entryId) latest.set(turn.entryId, i); });
  const renderTurn = (turn, idx) => {
    const isLast = idx === turns.length - 1;
    const isAfterPreview = !preview || idx >= previewAnchor;
    const active = isLast && isAfterPreview && !pending && !choices;
    const canSaveNote = onNote && !turn.isActionLog && !turn.notFoundDrink && turn.contextual !== false;
    const superseded = turn.entryId && latest.get(turn.entryId) !== idx;
    const entry = turn.entryId && !superseded && onOpenEntry && allRecords?.find(row => row.id === turn.entryId);
    const changed = superseded || (entry && turn.entryRevision && turn.entryRevision !== entry.revision);
    return <ChatTurn key={turn.id} question={turn.question} original={turn.original} recent={turn.date >= opened}
      status={turn.isActionLog ? 'saved' : 'answered'} actions={<>
      {active && turn.notFoundDrink && finishDrink && <div className="chips action-chips">
        {canCapture && <button type="button" className="primary" disabled={disabled} onClick={() => finishDrink(turn, 'capture')}>
          <Camera size={16} />{tr('Take photo to estimate', '拍照估算')}
        </button>}
        <button type="button" className="secondary" disabled={disabled} onClick={() => finishDrink(turn, 'label')}>
          <ScanLine size={16} />{tr('Scan label', '拍营养表')}
        </button>
        <button type="button" className="text" disabled={disabled} onClick={() => finishDrink(turn, 'manual')}>
          {tr('Enter manually', turn.notFoundDrink.kind === 'preset' ? '手动创建' : '手动填写')}
        </button>
      </div>}
      {active && turn.quickReplies?.length > 0 && <div className="chips">
        {turn.quickReplies.map(option => <button key={option} type="button" disabled={disabled} onClick={() => ask(option)}>{option}</button>)}
      </div>}
      {active && turn.suggestedLog && <div className="chips">
        <button type="button" className="template-chip" disabled={disabled} onClick={() => ask(lang === 'zh' ? `帮我记 ${turn.suggestedLog.description}` : `Log ${turn.suggestedLog.description}`)}>
          <Plus size={14} />{lang === 'zh' ? `记一笔 · ${turn.suggestedLog.label}` : `Log ${turn.suggestedLog.label}`}
        </button>
      </div>}
      {turn.evidence?.length > 0 && <Disclosure title={tr('Journal facts', '记录依据')}><ul>{turn.evidence.map((fact, i) => <li key={i}>{fact}</li>)}</ul></Disclosure>}
      {active && preview && <button type="button" className="text"
        onClick={() => proposalTop.current?.scrollIntoView({ block:'start' })}>
        <ArrowUp size={16} />{tr('Back to review', '回到待确认的内容')}</button>}
      {canSaveNote && <button className="text" disabled={disabled} onClick={() => onNote(turn)}>{turn.saved ? tr('Remove saved note', '取消保存笔记') : tr('Save note', '保存笔记')}</button>}
    </>}>
      <FormattedAnswer text={changed ? turn.answer?.split('\n')[0] : turn.answer} todayDay={todayDay} />
      {changed && <Meta>{tr('Updated later', '此后有修改')}</Meta>}
      {entry && <button type="button" className="text view-record" onClick={() => onOpenEntry(entry)}>
        {tr('View entry', '查看记录')} <ChevronRight size={15} />
      </button>}
      {turn.sources?.length > 0 && <><Meta>{tr('Web sources', '网页来源')}</Meta><Sources links={turn.sources} /></>}
    </ChatTurn>;
  };
  const content = turns.map(renderTurn);
  if (children && !choices) content.splice(previewAnchor, 0, children);
  if (choices) content.push(<ChatTurn key={choices.id} recent question={choices.question} status="answered"
    actions={<div className="portion-choices">{choices.matches.map((match, index) => {
      const item = match.before ?? match.items[match.choiceIndex ?? 0];
      const source = match.target?.row;
      return <button className="row" type="button" key={index} disabled={disabled}
        onClick={() => selectChoice(match)}>
        <span>{source && <time>{time(source)} </time>}{item.name}</span>
        <span>{choices.logging ? proposalSummary([item], lang) || portionText(item) : portionText(item)} <ChevronRight size={15} /></span>
      </button>;
    })}
      <button className="text" onClick={cancelChoice}>{tr('Cancel', '取消')}</button>
    </div>}>
    {choices.logging ? tr('Which shortcut did you use?', '这次用的哪一个？') : tr('Which one should I change?', '你想改哪一项？')}
  </ChatTurn>);
  if (pending && !turns.some(turn => turn.id === pending.id) && preview?.turnId !== pending.id)
    content.push(<ChatTurn key={pending.id} question={pending.question} status="thinking" recent />);
  return <div className="chat-log" aria-live="polite" aria-busy={disabled}>{content}</div>;
}
