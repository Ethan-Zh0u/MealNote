import React, { useState } from 'react';
import { ChevronDown, ScanLine } from 'lucide-react';
import { amount, amountUnit, intake } from '../shared/nutrition.js';
import { adjustDrink, consumedInput, editWholeValue, servingInput, wholeValues } from '../shared/entry-input.js';
import { changeUnitWeight } from '../shared/supplements.js';
import { applyLabelUpdate, applyPortion } from '../shared/journal-context.js';
import { Amount, countName, Disclosure, Meta, number } from './ui.jsx';
import { nutrientUnit, useI18n } from './i18n.js';
import { LabelSheet, LabelSummary, NutrientFields } from './NutritionInput.jsx';

function DrinkOptions({ item, change }) {
  const { tr } = useI18n();
  const options = [
    ['sugarSetting', tr('Sweetness', '糖度'), [
      ['Unsweetened', tr('Unsweetened', '无糖')], ['30% sugar', tr('30% sugar', '三分糖')],
      ['Half sugar', tr('Half sugar', '半糖')], ['70% sugar', tr('70% sugar', '七分糖')],
      ['Full sugar', tr('Full sugar', '全糖')],
    ]],
    ['milk', tr('Milk', '奶类'), [
      ['No milk', tr('No milk', '不加奶')], ['Milk', tr('Milk', '牛奶')],
      ['Oat milk', tr('Oat milk', '燕麦奶')], ['Skim milk', tr('Skim milk', '脱脂奶')],
      ['Coconut milk', tr('Coconut milk', '椰乳')],
    ]],
  ];
  return <Disclosure title={tr('Sweetness, milk & coffee', '糖度、奶类与浓缩份数')}>
    <div className="columns">
      {options.map(([key, name, choices]) => <label key={key}>{name}
        <select value={item[key] ?? ''} onChange={e => change(adjustDrink(item, { [key]: e.target.value }))}>
          <option value="">{tr('Not recorded', '未记录')}</option>
          {choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>)}
    </div>
    {item.caffeinePerShot != null && <Amount label={tr('Espresso shots', '浓缩份数')} value={item.shots}
      onChange={value => change(adjustDrink(item, { shots:amount(value) }))} />}
    {!item.recipe && <Meta>{tr('These details won’t change the nutrition you entered.', '这些选项只作备注，已填的营养值保持不变。')}</Meta>}
  </Disclosure>;
}

// The reference stays fixed while the user types or moves between portion buttons.
// Label serving sizes are suggestions. Only a tap or a typed amount counts as intake.
export function PortionInput({ item, change, preset = false, fixedServing = false }) {
  const { tr, lang } = useI18n();
  const drink = item.kind === 'drink' || item.kind === 'water';
  const unit = amountUnit(item);
  const byUnit = item.kind === 'supplement' && unit !== 'g';
  const [base, setBase] = useState(() => byUnit ? 1 : item.portionSize ?? item.served);
  const [editingBase, setEditingBase] = useState(false);
  const suggestion = !byUnit && item.label?.basis === unit ? item.label.servingSize : null;
  const label = drink ? tr('Full cup (mL)', '整杯容量 (mL)') : tr('Full portion', '整份大小') + ' (' + unit + ')';
  const actual = drink ? tr('Drank', '本次喝了') : item.kind === 'supplement' ? tr('Amount', '本次用量') : tr('Ate', '本次吃了');
  const max = byUnit ? 20 : item.kind === 'supplement' ? 500 : 5000;
  const portion = value => {
    const next = consumedInput(item, value, base);
    if (base > 0 && next.served !== base && !byUnit) next.portionSize = base;
    change(next);
  };
  const resize = value => {
    const next = servingInput(item, value, preset);
    setBase(next.served);
    change({ ...next, portionSize: undefined });
  };
  const size = <Amount label={label} value={item.served} max={max} onChange={resize} />;
  const changeSize = drink ? tr('Change cup size', '调整整杯容量') : tr('Change serving size', '调整整份大小');
  const count = countName(item, lang, base);
  const servingName = count ?? (drink ? tr('cup', '杯') : tr('serving', '份'));
  const reference = base > 0 && <small>1 {servingName} = {number(base)} {unit}</small>;
  const sizes = drink && <div className="chips drink-sizes">
    {[250, 350, 450, 500].map(ml => <button type="button" key={ml} aria-pressed={item.served === ml}
      onClick={() => resize(ml)}>{ml} mL</button>)}
  </div>;
  const serving = suggestion > 0 && suggestion <= max && <button type="button" className="secondary serving-suggestion"
    onClick={() => preset ? resize(suggestion) : portion(suggestion)}>
    {tr('1 serving', '1 份')} · {number(suggestion)} {unit}
  </button>;
  if (preset) return <div className="portion-input">{size}{serving}{!serving && sizes}</div>;
  const fractions = drink ? [tr('Half cup', '半杯'), tr('Full cup', '全杯'), tr('1.5 cups', '1.5 杯'), tr('2 cups', '2 杯')]
    : byUnit ? [0.5, 1, 1.5, 2].map(n => n + ' ' + unit)
    : count ? [tr('Half', '半' + count), ...[1, 1.5, 2].map(n => tr(String(n), n + ' ' + count))]
    : [tr('Half', '半份'), tr('All', '整份'), tr('1.5×', '1.5 份'), tr('2×', '2 份')];
  return <div className="portion-input">
    <div className="amount-line">
      <Amount label={actual + ' (' + unit + ')'} value={item.consumed} max={max} onChange={portion} />
      {!byUnit && (fixedServing ? reference : (base > 0 || editingBase) &&
        <button type="button" className="text portion-base" aria-expanded={editingBase}
          onClick={() => setEditingBase(open => !open)}>
          {reference ? <>{reference} <span className="sr-only">{changeSize}</span></> : changeSize}<ChevronDown size={15} />
        </button>)}
      {!(base > 0) && serving}
    </div>
    {editingBase && <div className="stack serving-base">{size}{sizes}</div>}
    {base > 0 && <div className="segments" role="group" aria-label={tr('Portion', '选择份量')}>
      {fractions.map((name, i) => {
        const value = base * ((i + 1) / 2);
        return <button type="button" key={name} disabled={value > max} aria-pressed={item.consumed === value}
          onClick={() => portion(value)}>{name}</button>;
      })}
    </div>}
    {item.consumed == null && item.servingFraction > 0 && !item.label && <Meta>
      {tr('Using the estimated serving. Enter a measured amount if known.', '按估算份量计算，有实测用量可以直接填。')}
    </Meta>}
    {!byUnit && !fixedServing && !editingBase && !(base > 0) &&
      <button type="button" className="text portion-base" aria-expanded={false} onClick={() => setEditingBase(true)}>
        {changeSize}<ChevronDown size={15} />
      </button>}
    {byUnit && <Amount label={tr('Grams per ' + unit, '每' + unit + '重量 (g)')} value={item.gramsPerUnit}
      max={500} onChange={v => change(changeUnitWeight(item, amount(v)))} />}
  </div>;
}

export function ItemInputs({ item, change, preset = false, showLabel = true, fixedServing = false,
  showPortion = true, allowAI = false, showDrinkOptions = true }) {
  const { tr, lang } = useI18n();
  const [reading, setReading] = useState(false);
  if (item.kind === 'water') return <div className="item-input">
    <h2>{item.name}</h2>
    {showPortion && <PortionInput key={item.id} item={item} change={change} />}
  </div>;
  const drink = item.kind === 'drink';
  const unit = amountUnit(item);
  const name = drink ? tr('Drink name', '饮品名称') : item.kind === 'supplement'
    ? tr('Product name', '产品名称') : tr('Food name', '食物名称');
  const per = item.served > 0 ? number(item.served) + ' ' + unit : '';
  const heading = per ? tr('Nutrition for ', '营养 · ') + per : tr('Full serving nutrition', '整份营养');
  const nutrients = <NutrientFields values={wholeValues(item)} kind={item.sportsKind ?? item.kind}
    main={preset ? ['kcal'] : undefined} onChange={(key, value) => change(editWholeValue(item, key, value))} />;
  const label = showLabel && <>
    <button type="button" className="text label-link" aria-haspopup="dialog" onClick={() => setReading(true)}>
      <ScanLine size={17} />{item.label ? tr('Check label', '查看包装标签') : tr('Scan or paste label', '拍或粘贴营养表')}
    </button>
    {reading && <LabelSheet fixedBasis unit={unit === 'mL' ? unit : 'g'} kind={item.sportsKind ?? item.kind}
      initial={item.label} allowAI={allowAI} onDismiss={() => setReading(false)}
      onRemove={item.label && (() => {
        change({ ...item, label:null, source:item.source === 'label' ? item.original ? 'estimate' : 'manual' : item.source });
        setReading(false);
      })} onUse={(next, replace) => {
        change(applyLabelUpdate(item, next, replace) ?? item);
        setReading(false);
      }} />}
  </>;
  return <div className="item-input">
    <label>{name}<input maxLength={100} value={item.name} onChange={e => change({ ...item, name: e.target.value })} /></label>
    {showPortion && <PortionInput key={item.id} item={item} change={change} preset={preset} fixedServing={fixedServing} />}
    {item.cupGrams && <Meta>{tr('Estimate for a 240 mL cup', '按 240 mL 一杯估算')} · {number(item.cupGrams)} g</Meta>}
    {preset ? <div className="row"><h2>{tr('Per cup', '每杯营养')}</h2>{label}</div> : label}
    {item.label && !per ? <LabelSummary label={item.label} /> : preset ? nutrients :
      showPortion ? <Disclosure key={!!item.label} title={heading} defaultOpen={!item.label && item.source === 'manual' && intake(item).kcal == null}>{nutrients}</Disclosure>
        : <><h2>{heading}</h2>{nutrients}</>}
    {drink && showDrinkOptions && <DrinkOptions item={item} change={change} />}
    {!preset && item.label?.values?.kcal != null && item.consumed > 0 && intake(item).kcal != null && <Meta>
      {tr('From label', '按包装计算')} · {number(intake(item).kcal)} {nutrientUnit('kcal', lang)}
    </Meta>}
  </div>;
}

// For an existing item the amount is the only input needed for a normal log.
export function PortionFields({ item, change, preset = false, ai }) {
  const { tr } = useI18n();
  const options = item.kind === 'drink' && !!(item.recipe || item.caffeinePerShot);
  const [reset, setReset] = useState(0);
  const original = item.original;
  return <div className="result-controls">
    <PortionInput key={reset} item={item} change={change} preset={preset} />
    {options && <DrinkOptions item={item} change={change} />}
    {item.kind !== 'water' && <Disclosure title={tr('Name & nutrition', '修改名称和营养')}
      defaultOpen={!item.name?.trim() || (preset && intake(item).kcal == null)}>
      <ItemInputs item={item} change={change} preset={preset} showPortion={false} allowAI={ai} showDrinkOptions={!options} />
      {original?.served > 0 && (item.served !== original.served || item.consumed !== original.served) &&
        <button type="button" className="text" onClick={() => {
          const restored = applyPortion({ ...item, served: original.served, portionSize: undefined }, { kind: 'fraction', value: 1 });
          if (restored) { change(restored); setReset(n => n + 1); }
        }}>{tr('Restore original portion', '恢复最初份量')} · {number(original.served)} {amountUnit(item)}</button>}
      {original?.name && original.name !== item.name &&
        <button type="button" className="text" onClick={() => change({ ...item, name: original.name, nutrition: original.nutrition,
          nutritionBasis: original.served, source: 'estimate' })}>{tr('Restore original estimate', '恢复原始估算')} · {original.name}</button>}
    </Disclosure>}
  </div>;
}
