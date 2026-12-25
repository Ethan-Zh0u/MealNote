import React, { useState } from 'react';
import { entryIssue, MealRow } from './MealRow.jsx';
import { intake, summarize, validAmount } from '../shared/nutrition.js';
import { canSaveDrink, hasIntake } from '../shared/entry-input.js';
import { nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { ItemInputs, PortionFields } from './ItemInputs.jsx';
import { missingNutrients, supplementTypes } from '../shared/supplements.js';
import { SupplementRecipe } from './SupplementRecipe.jsx';
import { Disclosure, Meta, number, Sources, SupplementAmounts } from './ui.jsx';

export function proposalSummary(items, lang) {
  const total = summarize([{ items }]);
  const value = key => {
    const metric = total[key];
    if (!metric.known) return null;
    const text = number(metric.value) + ' ' + nutrientUnit(key, lang);
    return metric.known === metric.total ? text : (lang === 'zh' ? '已知 ' : 'Known ') + text;
  };
  return [
    value('kcal'),
    value('protein') && total.protein.value > 0 ? nutrientLabel('protein', lang) + ' ' + value('protein') : null,
    total.fluid.value > 0 && value('fluid'),
  ].filter(Boolean).join(' · ');
}

export function tierBadge(item, tr) {
  if (item.source === 'label' && validAmount(item.label?.values?.kcal)) return tr('Package label', '包装标签');
  if (item.estimateTier === 'verified') return tr('Published data', '公开资料');
  if (item.estimateTier === 'verified_partial') return tr('Partial match', '部分数据已核实');
  if (item.estimateTier === 'category_estimate') return tr('Category estimate', '同类估算');
  if (item.source === 'estimate' && Object.values(item.nutrition ?? {}).some(validAmount)) return tr('AI estimate', 'AI 估算');
  return null;
}

export function MacroStrip({ item, hideEnergy = false }) {
  const { lang, tr } = useI18n();
  const values = intake(item);
  const keys = item.kind === 'drink'
    ? ['kcal', 'caffeine', 'sugar', 'protein', 'carbs', 'fat']
    : ['kcal', 'protein', 'carbs', 'fat', 'sugar'];
  const shown = keys.filter(key => !(hideEnergy && key === 'kcal') && values[key] != null && (values[key] > 0 || ['kcal','protein','caffeine'].includes(key)));
  if (!shown.length && item.kind === 'water') return null;
  return <div className="macro-strip">
    {!hideEnergy && values.kcal == null && <small>{tr('Calories unknown', '热量未知')}</small>}
    {shown.map(key => <span key={key} className="macro-pill">
      <small>{nutrientLabel(key, lang)}</small>
      <b data-nutrient={key}>{number(values[key])} {nutrientUnit(key, lang)}</b>
    </span>)}
  </div>;
}

function MealLine({ item, before, preset, recipe, change, remove, disabled, ai, solo, editing, toggle, badge, issue }) {
  const { tr } = useI18n();
  const details = solo || editing;
  return <section className="meal-line">
    <MealRow item={item} active={editing} disabled={disabled} onClick={toggle} before={before} note={badge} issue={issue} />
    {details && !recipe && item.kind !== 'water' && (item.kind === 'supplement' ?
      <SupplementAmounts item={item} /> : <MacroStrip item={item} hideEnergy />)}
    {details && item.referenceRecipe && <Meta>{tr('Recommended order', '官网推荐点单')} · {item.referenceRecipe}</Meta>}
    {item.fallbackLabel && <Meta>{tr('Reference', '参考')} · {item.fallbackLabel}</Meta>}
    {!!item.sources?.length && !(recipe && editing) && <Disclosure title={tr('Sources', '查看数据来源')} className="source-details">
      <Sources links={item.sources} />
    </Disclosure>}
    {editing && <fieldset className="meal-adjust" disabled={disabled}>
      {preset ? <ItemInputs item={item} change={change} preset allowAI={ai} /> : <>
        {recipe ? <SupplementRecipe item={item} change={change} ai={ai} disabled={disabled} inline review log />
          : <PortionFields item={item} change={change} ai={ai} />}
        {remove && <button type="button" className="text remove-line" onClick={remove}>
          {tr('Remove from preview', '从这餐移除')}<span className="sr-only">{item.name}</span>
        </button>}
      </>}
    </fieldset>}
  </section>;
}

export function MealProposal({ preview, change, disabled, ai, pending, current }) {
  const { tr, lang } = useI18n();
  const { items, type } = preview;
  const drinkPreset = type === 'preset' && items.length === 1 && items[0].kind === 'drink';
  const incomplete = item => drinkPreset ? !canSaveDrink(item)
    : !(type === 'update' && !preview.manual && (pending || item.consumed === 0)) && !hasIntake(item);
  const recipe = item => ['log', 'append'].includes(type) && item.kind === 'supplement' && Object.hasOwn(supplementTypes, item.sportsKind);
  const needsLabel = item => recipe(item) && missingNutrients(item).length > 0;
  const missing = items.find(incomplete) ?? items.find(needsLabel);
  const [selected, setSelected] = useState(missing?.id ?? (preview.manual && items.length === 1 ? items[0].id : undefined));
  const active = selected === null ? null : items.some(item => item.id === selected) ? selected : missing?.id;
  const row = type === 'update' && (preview.target?.row ?? current);
  const wholeMeal = row?.items?.length > 1;
  const updated = wholeMeal ? row.items.map(original => items.find(i => i.id === original.id) ?? original) : items;
  const total = !missing && updated.length > 1 && proposalSummary(updated, lang);
  const badges = items.map(item => tierBadge(item, tr));
  const common = badges.every(badge => badge === badges[0]) && badges[0];
  return <div className="meal-lines">
    <div className="meal-list-note">
      <small>{common || tr('Items', '核对明细')}</small>
      <small>{active ? tr('Tap again to collapse', '再点一次收起') : tr('Tap an item to edit', '点选可修改')}</small>
    </div>
    {items.map((item, index) => <MealLine key={item.id} item={item} preset={drinkPreset} ai={ai} solo={items.length === 1}
      editing={active === item.id} toggle={() => setSelected(active === item.id ? null : item.id)}
      recipe={recipe(item)} badge={!common && badges[index]} issue={incomplete(item) ? entryIssue(item, tr, drinkPreset)
        : needsLabel(item) && tr('Check nutrition', '待核对营养值')}
      before={type === 'update' && !preview.beforeItems?.includes(item)
        ? preview.beforeItems?.find(i => i.id === item.id) ?? preview.before : null} disabled={disabled}
      remove={items.length > 1 && ['log', 'append', 'preset'].includes(type) && (() => change(items.filter(i => i.id !== item.id)))}
      change={updated => change(items.map(original => original.id === item.id ? updated : original))} />)}
    {total && <div className="row proposal-total" aria-live="polite">
      <span>{wholeMeal ? tr('Meal total', '整餐合计') : tr('Total', '合计')}</span><strong>{total}</strong>
    </div>}
  </div>;
}
