import React, { useState } from 'react';
import { canSaveDrink, hasIntake } from '../shared/entry-input.js';
import { PortionFields } from './ItemInputs.jsx';
import { entryIssue, MealRow } from './MealRow.jsx';
import { MacroStrip, tierBadge } from './MealProposal.jsx';
import { useI18n } from './i18n.js';
import { Disclosure, Meta, Sources } from './ui.jsx';

export function PhotoItems({ items, excluded, select, change, preset, ai, busy }) {
  const { tr } = useI18n();
  const multi = items.length > 1;
  const needsAmount = item => preset ? !canSaveDrink(item) : !hasIntake(item);
  const [editing, setEditing] = useState(() => items.find(item => !excluded.includes(item.id) && needsAmount(item))?.id);
  return <div className="photo-items">
    {multi && <div className="meal-list-note">
      <small>{preset ? tr('Choose one drink', '选一款饮品存为常用') : tr('Items to log', '勾选吃喝的项目')}</small>
      <small>{tr('Tap to edit portions', '点选可改份量')}</small>
    </div>}
    {items.map(item => {
      const selected = !excluded.includes(item.id);
      const expanded = selected && (!multi || editing === item.id);
      const note = item.label ? tr('Label per 100 ', '标签每 100 ') + item.label.basis : item.fallbackLabel
        ? tr('Estimated from ', '同类估算 · ') + item.fallbackLabel
        : tierBadge(item, tr);
      const name = item.name || tr('Unnamed item', '未命名');
      return <section className="result-item" key={item.id}>
        {multi ? <div className="photo-line">
          <label className="check">
            <input type={preset ? 'radio' : 'checkbox'} disabled={busy || preset && item.kind !== 'drink'}
              checked={selected} aria-label={tr('Include ', '计入 ') + name} onChange={e => {
                select(item.id, e.target.checked);
                if (e.target.checked && (needsAmount(item) || preset)) setEditing(item.id);
                if (!e.target.checked && expanded) setEditing(null);
              }} />
          </label>
          <MealRow item={item} title={name} active={expanded} disabled={busy || !selected}
            note={selected && note} issue={selected && needsAmount(item) && entryIssue(item,tr,preset)}
            onClick={() => setEditing(expanded ? null : item.id)} />
        </div> : <div className="row"><h2>{name}</h2>{note && <small>{note}</small>}</div>}
        {expanded && (!preset || item.kind === 'drink') && <fieldset className="detail-adjust stack" disabled={busy}>
          <PortionFields item={item} change={change} preset={preset} ai={ai} />
          {hasIntake(item) && <MacroStrip item={item} hideEnergy />}
          {item.sources?.length > 0 && <Disclosure title={tr('Sources', '查看数据来源')}>
            <Sources links={item.sources} />
          </Disclosure>}
        </fieldset>}
      </section>;
    })}
    {!items.length && <Meta>{tr('No items left. Go back to try again.', '没有可保存的项目，请返回重新识别。')}</Meta>}
  </div>;
}
