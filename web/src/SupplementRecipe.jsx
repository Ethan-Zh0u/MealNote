import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Pencil, ScanLine } from 'lucide-react';
import { amount, fields, intake, validAmount } from '../shared/nutrition.js';
import { applyLabelUpdate, applyPortion } from '../shared/journal-context.js';
import { changeUnitWeight, missingNutrients, supplementTypes, withReference, withUnitValues } from '../shared/supplements.js';
import { useI18n, nutrientLabel, nutrientUnit } from './i18n.js';
import { Amount, Disclosure, Meta, number, Sources, SupplementAmounts } from './ui.jsx';
import { LabelSheet, NutrientFields } from './NutritionInput.jsx';

export function NutritionLine({ values, keys }) {
  const { lang } = useI18n();
  const details = fields.filter(([key]) => validAmount(values?.[key]) && (!keys || keys.includes(key)))
    .map(([key]) => nutrientLabel(key, lang) + ' ' + number(values[key]) + ' ' + nutrientUnit(key, lang));
  return details.length ? <Meta>{details.join(' · ')}</Meta> : null;
}

export function AmountOnlyLog({ disabled, onLog }) {
  const { tr } = useI18n();
  return <Disclosure title={tr('Just log the amount', '只记用量')}>
    <Meta>{tr('Missing nutrients will stay unknown.', '缺少的营养值会留空。')}</Meta>
    <button type="button" className="secondary" disabled={disabled} onClick={onLog}>
      {tr('Log known values', '仅记录已知信息')}
    </button>
  </Disclosure>;
}

function SupplementPortion({ item, change }) {
  const { tr, lang } = useI18n();
  const byWeight = item.unit === 'g';
  const options = byWeight ? [5, 10, 30, 50] : [0.5, 1, 1.5, 2];
  const [other, setOther] = useState(!options.includes(item.consumed));
  function set(value) {
    const portion = { kind: 'amount', unit: item.unit, value };
    change(applyPortion(item, portion) ?? { ...item, consumed: value });
  }
  return <div className="portion-options">
    <div className="segments" role="group" aria-label={tr('Amount taken', '本次用量')}>
      {options.map(n => <button type="button" key={n} aria-pressed={item.consumed === n && !other}
        onClick={() => { set(n); setOther(false); }}>{n} {item.unit}{lang === 'en' && !byWeight && n !== 1 ? 's' : ''}</button>)}
      <button type="button" aria-pressed={other} onClick={() => setOther(!other)}>{tr('Other', '其他')}</button>
    </div>
    {(other || !options.includes(item.consumed)) && <Amount label={tr('Amount taken', '实际用量') + ' (' + item.unit + ')'}
      max={byWeight ? 500 : 20} value={item.consumed} onChange={v => set(amount(v))} />}
  </div>;
}

export function ServingChoice({ item, values, use, cancel }) {
  const { tr } = useI18n();
  const [units, setUnits] = useState('');
  return <div className="stack serving-check">
    <strong>{tr('How many ' + item.unit + 's in one serving?', '包装上的 1 份是几' + item.unit + '？')}</strong>
    <NutritionLine values={values} />
    <div className="chips">{[1, 2].map(n => <button key={n} type="button" onClick={() => use(n)}>
      {tr('1 serving = ' + n + ' ' + item.unit + (n > 1 ? 's' : ''), '1 份是 ' + n + ' ' + item.unit)}
    </button>)}</div>
    <div className="columns">
      <Amount label={tr('Other', '其他') + ' (' + item.unit + ')'} value={units} max={20} onChange={setUnits} />
      <button type="button" className="secondary" disabled={!(units > 0 && units <= 20)} onClick={() => use(Number(units))}>
        {tr('Convert', '换算')}
      </button>
    </div>
    <button type="button" className="text" onClick={cancel}>{tr('Ignore these values', '暂不使用这组数据')}</button>
  </div>;
}

export function SupplementRecipe({ item, change, ai, log = false, status, onEdit, disabled = false, inline = false,
  review = false, variants = [], choose }) {
  const { lang, tr } = useI18n();
  const [panel, setPanel] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [otherProduct, setOtherProduct] = useState(false);
  const [editing, setEditing] = useState(false);
  const [weightOpen, setWeightOpen] = useState(false);
  const type = supplementTypes[item.sportsKind];
  const missing = missingNutrients(item.unit === 'g' ? item : { ...item, consumed:1 });
  const unit = item.unit;
  const byWeight = unit === 'g';
  const weight = item.gramsPerUnit || type.referenceGrams;
  const hasLabel = Object.values(item.label?.values ?? {}).some(validAmount);
  const hasValues = Object.values(item.nutrition ?? {}).some(validAmount);
  const needsWeight = hasLabel && !byWeight && !item.gramsPerUnit;
  const choosing = variants.length > 0 && !hasLabel && !hasValues && !otherProduct;
  const complete = !missing.length && !needsWeight;
  const compact = review && complete && !panel;
  const hasEstimate = item.estimateTier === 'category_estimate';
  const extra = fields.map(([key]) => key).filter(k => !type.required.includes(k));
  const values = intake(item);
  const perUnit = byWeight ? {} : intake(item, 1);
  const servingSize = item.label?.servingSize;
  const weightTitle = tr('Weight per ' + unit, '每' + unit + '重量');
  const toggle = key => setPanel(panel === key ? '' : key);
  function useLabel(label, replace) {
    const next = applyLabelUpdate(item, label, replace);
    if (next) {
      change({ ...next, estimateTier: next.referenceFields?.length ? 'category_estimate' : undefined });
      setPanel('');
      setWeightOpen(false);
    }
  }
  return <fieldset className="stack recipe-editor" disabled={disabled} aria-label={tr('Supplement details', '补剂详情')}>
    {renaming || !item.name?.trim() ? <label>{tr('Product and flavor', '产品和口味')}
      <input maxLength={100} value={item.name} onChange={e => change({ ...item, name: e.target.value })} />
    </label> : !inline && <div className="row recipe-title"><h2>{item.name}</h2>
      {onEdit ? <button type="button" className="text" onClick={onEdit}><Pencil size={16} />{tr('Edit recipe', '编辑配方')}</button>
        : <button type="button" className="icon" aria-label={tr('Edit product name', '修改产品名称')} onClick={() => setRenaming(true)}>
        <Pencil size={17} />
      </button>}
    </div>}
    {log && <SupplementPortion item={item} change={change} />}
    {choosing && <div className="variant-list">
      <Meta>{tr('Which matches your package?', '你用的是哪一款？')}</Meta>
      {variants.map(name => <button type="button" key={name} onClick={() => choose(name)}>
        {name}<ChevronRight size={16} aria-hidden="true" />
      </button>)}
      <button type="button" className="text" onClick={() => setOtherProduct(true)}>
        {tr('Other flavor or enter manually', '其他口味或手动填写')}
      </button>
    </div>}
    {(hasValues || (hasLabel && !needsWeight)) && (!log || item.consumed > 0) && <div className="recipe-summary">
      <strong>{log ? tr('This intake', '本次摄入') : tr('Per ' + unit, '每' + unit)}</strong>
      <SupplementAmounts item={item} keys={type.required} />
      {(hasEstimate || item.estimatedWeight) && <Meta>{[
        hasEstimate && tr('Category estimate', '含同类估算值'),
        item.estimatedWeight && tr('Estimated weight per ' + unit, '每' + unit + '重量为估算值'),
      ].filter(Boolean).join(' · ')}</Meta>}
      {extra.some(k => validAmount(values[k])) && <Disclosure title={tr('Other nutrients', '其余营养值')}>
        <NutritionLine values={values} keys={extra} />
      </Disclosure>}
    </div>}
    {item.sources?.length > 0 && <Disclosure title={tr('Check the source', '查看数据来源')}>
      <Meta>{tr('Compare the flavor and serving size with your package.', '请核对产品、口味及包装份量。')}</Meta>
      <Sources links={item.sources} />
    </Disclosure>}
    {!hasLabel && !hasValues && status === 'offline' && <Meta>{tr('Search is unavailable. Scan your package or enter values.', '暂时无法联网，可拍包装或手填。')}</Meta>}
    {!hasLabel && !hasValues && !variants.length && status === 'missing' && <Meta>{tr('No matching label yet. Check the flavor or scan the package.', '没有找到完全匹配的营养表，可以补充口味或拍包装。')}</Meta>}
    {!choosing && missing.length > 0 && !needsWeight && !panel && <Meta>{(log ? tr('Missing ', '还缺 ') : tr('Needed for a shortcut · ', '存为常用还缺 ')) +
      missing.map(k => nutrientLabel(k, lang)).join(lang === 'zh' ? '、' : ', ')}</Meta>}
    {!choosing && !needsWeight && type.reference && missing.length > 0 && !panel && <button type="button" className={hasLabel || hasValues ? 'secondary' : 'primary'}
      disabled={item.gramsPerUnit != null && !(item.gramsPerUnit > 0 && item.gramsPerUnit <= 500)}
      onClick={() => { change(withReference(item)); setPanel(''); }}>
      {hasLabel || hasValues ? tr('Estimate missing values', '用同类估算补缺') :
        tr('Use standard ' + type.en[0].toLowerCase() + ' estimate', '按常规' + type.zh[0] + '估算')}
      {!byWeight && (!(hasLabel || hasValues) || !item.gramsPerUnit) && ' (' + weight + ' g/' + unit + ')'}
    </button>}
    {compact && <button type="button" className="text recipe-adjust" aria-expanded={editing || weightOpen}
      onClick={() => { setEditing(!editing && !weightOpen); setWeightOpen(false); }}>
      {byWeight ? tr('Edit nutrition', '改营养值') : tr('Edit nutrition or weight per ' + unit, '改营养值或每' + unit + '重量')}
      <ChevronDown size={16} aria-hidden="true" />
    </button>}
    {!onEdit && !choosing && (!compact || editing || weightOpen) && <><div className="recipe-tools">
      {inline && !renaming && <button type="button" className="text" onClick={() => setRenaming(true)}>
        {tr('Edit name', '改名称')}
      </button>}
      <button type="button" className="text" aria-haspopup="dialog" onClick={() => toggle('label')}>
        <ScanLine size={17} />{tr('Scan or paste label', '拍或粘贴营养表')}
      </button>
      {!byWeight && <button type="button" className="text" aria-expanded={panel === 'manual'} onClick={() => toggle('manual')}>
        {tr('Enter per ' + unit, '手填每' + unit + '营养')}
      </button>}
    </div>
    {panel === 'label' && <LabelSheet initial={item.label} kind={item.sportsKind} unit="g" fixedBasis
      allowAI={ai} onUse={useLabel} onDismiss={() => setPanel('')} />}
    {panel === 'manual' && !byWeight && <div className="stack">
      <Meta>{tr('Values per ' + unit + '. Only edited fields change.', '每' + unit + '的营养值。只会替换你修改的项目。')}</Meta>
      <NutrientFields kind={item.sportsKind} values={perUnit}
        onChange={(key, value) => change(withUnitValues(item, { [key]: amount(value) }))} />
    </div>}
    </>}
    {/* Keep one input mounted when the first digit makes the recipe complete. */}
    {!byWeight && !choosing && !onEdit && <>
      {needsWeight && <div><strong>{tr('Per 100 g', '每 100 g')}</strong><NutritionLine values={item.label.values} /></div>}
      {!needsWeight && !compact && <button className="text recipe-adjust" type="button" aria-expanded={weightOpen}
        onClick={() => setWeightOpen(!weightOpen)}>
        {weightTitle + (item.gramsPerUnit > 0 ? ' · ' + number(item.gramsPerUnit) + ' g' : tr(' (optional)', '（选填）'))}
        <ChevronDown size={16} aria-hidden="true" />
      </button>}
      {(weightOpen || needsWeight || (compact && editing)) && <Amount label={weightTitle + ' (g)'}
        value={item.gramsPerUnit} max={500} onFocus={() => setWeightOpen(true)}
        onChange={v => { setWeightOpen(true); change(changeUnitWeight(item, amount(v))); }} />}
      {needsWeight && servingSize > 0 && servingSize <= 500 && <button type="button" className="secondary"
        onClick={() => change(changeUnitWeight(item, servingSize))}>
        {tr('One ' + unit + ' is one serving', '一' + unit + '就是一份') + ' (' + number(servingSize) + ' g)'}
      </button>}
      {needsWeight && type.referenceGrams && <button type="button" className="text" onClick={() =>
        change(changeUnitWeight(item, type.referenceGrams, true))}>
        {tr('Estimate at ' + type.referenceGrams + ' g/' + unit, '按 ' + type.referenceGrams + ' g/' + unit + ' 估算重量')}
      </button>}
    </>}
  </fieldset>;
}
