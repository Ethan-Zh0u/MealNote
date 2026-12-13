import React, { useLayoutEffect, useRef } from 'react';
import { amountUnit, intake } from '../shared/nutrition.js';
import { nutrientUnit, useI18n } from './i18n.js';
import { countName, number, portionText } from './ui.jsx';

// Called only for rows which cannot be saved. A folded row should tell the
// person what to fix without making them open every item in a mixed meal.
export function entryIssue(item, tr, preset = false) {
  if (!item.name?.trim()) return tr('Enter a name', '请填写名称');
  const unit = amountUnit(item);
  const max = item.kind === 'supplement' ? unit === 'g' ? 500 : 20 : 5000;
  if (item.consumed > max || item.served > max) return tr('Maximum ', '用量上限为 ') + max + ' ' + unit;
  if (preset && !(item.served > 0)) return tr('Enter the cup size', '请填写整杯容量');
  if (item.kind === 'water' && item.consumed == null)
    return tr('How many mL of water did you drink?', '这次实际喝了多少毫升水？');
  if (!preset && !(item.consumed > 0) && !(item.servingFraction > 0 && !item.label)) {
    return tr('Enter the amount consumed', '请填写本次用量');
  }
  if (item.kind !== 'supplement' && item.served != null && item.consumed > item.served) {
    return tr('Check the serving size', '本次用量超过整份大小，请核对');
  }
  if (item.gramsPerUnit != null && !(item.gramsPerUnit > 0 && item.gramsPerUnit <= 500)) {
    return tr('Check the unit weight', '请核对每份克重');
  }
  if (preset && intake(item, item.served).kcal == null) return tr('Enter calories per cup. Zero is valid.', '请填写整杯热量，零热量填 0');
  return tr('Check the nutrition values', '请核对营养数值');
}

function readablePortion(item, lang) {
  const size = portionText(item,lang);
  const unit = countName(item, lang);
  if (!unit || !item.consumed) return size;
  const count = item.consumed / item.gramsPerPortion;
  if (!Number.isInteger(count * 2) || count > 10) return size;
  if (lang === 'zh' && count === .5) return '半' + unit + ' · ' + size;
  const name = lang === 'en' && count > 1 ? unit + 's' : unit;
  return number(count) + ' ' + name + ' · ' + size;
}

// A whole line is one touch target. The accessible name describes the action
// while the text stays focused on the food, its portion and its energy.
export function MealRow({ item, active, disabled, onClick, note, issue, showEnergy = true, before, title }) {
  const { tr, lang } = useI18n();
  const opening = useRef(null);
  // Reveal the editor above the fixed actions only when someone opens this
  // row. Do not move the page on initial render or as amounts are typed.
  useLayoutEffect(() => {
    if (active) opening.current?.scrollIntoView({ block:'nearest' });
    opening.current = null;
  }, [active]);
  const kcal = intake(item).kcal;
  const unit = nutrientUnit('kcal', lang);
  const portion = row => portionText(row, lang) +
    (intake(row).kcal == null ? '' : ' · ' + number(intake(row).kcal) + ' ' + unit);
  return <button type="button" className="meal-row" onClick={event => {
    opening.current = active ? null : event.currentTarget;
    onClick();
  }} disabled={disabled}
    aria-expanded={active}>
    <span className="meal-row-action">
      <span className="sr-only">{active ? tr('Done editing ', '收起 ') : tr('Edit ', '调整 ')}</span>
      <span className="meal-row-name">{title || item.name?.trim() || tr('Unnamed item', '未命名')}</span>
    </span>
    <span className="meal-row-values">
      {before && portion(before) !== portion(item) ? <span className="diff-row">
        <span>{portion(before)}</span><span aria-hidden="true">→</span><strong>{portion(item)}</strong>
      </span> : <>
        <span className="meal-row-size">{readablePortion(item, lang)}</span>
        {showEnergy && <span className="meal-row-energy">{kcal == null
          ? tr('Unknown', '热量未知') : <>{number(kcal)} <small>{unit}</small></>}</span>}
      </>}
    </span>
    {issue ? <small className="meal-row-note field-issue">{issue}</small>
      : note && <small className="meal-row-note">{note}</small>}
  </button>;
}
