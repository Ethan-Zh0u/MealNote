import React, { useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { intake, summarize } from '../shared/nutrition.js';
import { canSaveDrink } from '../shared/entry-input.js';
import { drinkPreset } from '../shared/journal-context.js';
import { readyRecipe, recipesFor, supplementItem, supplementKinds, supplementTypes } from '../shared/supplements.js';
import { nutrientUnit, useI18n } from './i18n.js';
import { LogIcon } from './LogIcon.jsx';
import { useLogReceipt } from './useLogReceipt.jsx';
import { Meta, number, portionText, Top } from './ui.jsx';

function mealMeta(meal, lang, tr) {
  const items = meal.items ?? [];
  const total = summarize([{ items }]);
  const parts = [];
  if (items.length > 1) parts.push(tr(`${items.length} items`, `${items.length} 项`));
  else if (items[0]) parts.push(portionText(items[0], lang));
  if (total.kcal.known) parts.push(`${number(total.kcal.value)} ${nutrientUnit('kcal', lang)}`);
  if (total.protein.known && total.protein.value > 0) parts.push(tr(`Protein ${number(total.protein.value)} g`, `蛋白质 ${number(total.protein.value)} g`));
  return parts.join(' · ');
}

function drinkMeta(tag, tr) {
  const { kcal, caffeine } = intake(tag);
  const parts = [tag.served > 0 ? `${number(tag.served)} mL` : tr('Cup size needed', '待填容量')];
  if (kcal != null) parts.push(tr(`${number(kcal)} kcal`, `${number(kcal)} 千卡`));
  if (caffeine != null && caffeine > 0) parts.push(tr(`${number(caffeine)} mg caffeine`, `咖啡因 ${number(caffeine)} mg`));
  return parts.join(' · ');
}

function supplementMeta(kind, recipe, lang, tr) {
  const item = supplementItem(kind, 1, lang, recipe);
  const values = intake(item);
  const category = supplementTypes[kind][lang][0];
  const parts = item.name === category ? [] : [category];
  if (item.gramsPerUnit) parts.push(`${number(item.gramsPerUnit)} g/${item.unit}`);
  if (values.kcal != null) parts.push(`${number(values.kcal)} ${nutrientUnit('kcal', lang)}`);
  if (values.protein > 0) parts.push(tr(`Protein ${number(values.protein)} g`, `蛋白质 ${number(values.protein)} g`));
  return { item, text: parts.join(' · '), ready: !recipe.draft && readyRecipe(item) };
}

export function UsualsLibrary({
  day, settings, records, back, initialTab = 'all',
  onLogItems, onUndo,
  onAddMeal, onEditMeal,
  onAddDrink, onEditDrink,
  onOpenSupplement, onAddSupplement,
}) {
  const { lang, tr } = useI18n();
  const [tab, setTab] = useState(initialTab);
  const { busy, setBusy, setStatus, receipt } = useLogReceipt(records, onUndo);
  const [notice, setNotice] = useState('');

  const meals = useMemo(() => [...(settings.meals ?? [])]
    .filter(meal => meal?.items?.length)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)), [settings.meals]);
  const drinks = settings.tags ?? [];
  const supplements = useMemo(() => supplementKinds
    .flatMap(kind => recipesFor(settings, kind).map(recipe => ({ kind, recipe })))
    .sort((a, b) => (b.recipe.updatedAt ?? 0) - (a.recipe.updatedAt ?? 0)), [settings]);

  const totalCount = meals.length + drinks.length + supplements.length;

  async function logNow(title, items) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    setStatus('');
    try {
      const entry = await onLogItems(items, title);
      setStatus(tr(`Logged ${title}.`, `已记录「${title}」。`), entry);
    } catch (issue) {
      setStatus(issue.message);
    } finally {
      setBusy(false);
    }
  }

  const tabs = [
    ['all', tr('All', '全部'), totalCount],
    ['meals', tr('Meals', '餐食'), meals.length],
    ['drinks', tr('Drinks', '饮品'), drinks.length],
    ['supplements', tr('Supps', '补剂'), supplements.length],
  ];

  const showMeals = (tab === 'all' || tab === 'meals') && meals.length > 0;
  const showDrinks = (tab === 'all' || tab === 'drinks') && drinks.length > 0;
  const showSupps = (tab === 'all' || tab === 'supplements') && supplements.length > 0;
  const emptyInTab = !showMeals && !showDrinks && !showSupps;

  return <section className="screen usuals-page">
    <Top title={tr('My usuals', '我的常用')} day={day} back={back} backDisabled={busy} />
    <div className="segments usuals-tabs" role="group" aria-label={tr('Usuals category', '常用分类')}>
      {tabs.map(([key, label, count]) => <button key={key} type="button" aria-pressed={tab === key}
        onClick={() => setTab(key)}>{label}{count > 0 ? ` (${count})` : ''}</button>)}
    </div>
    <div className="usuals-create-bar" data-tab={tab}>
      {(tab === 'all' || tab === 'meals') && <button type="button" disabled={busy}
        aria-label={tr('New meal usual', '新建常用餐食')}
        onClick={() => onAddMeal(setNotice)}>
        <Plus size={15} /><span>{tab === 'all' ? tr('Meal', '新建餐食') : tr('New meal usual', '新建常用餐食')}</span>
      </button>}
      {(tab === 'all' || tab === 'drinks') && <button type="button" disabled={busy}
        aria-label={tr('New drink usual', '新建常用饮品')}
        onClick={() => onAddDrink(setNotice)}>
        <Plus size={15} /><span>{tab === 'all' ? tr('Drink', '新建饮品') : tr('New drink usual', '新建常用饮品')}</span>
      </button>}
      {(tab === 'all' || tab === 'supplements') && <button type="button" disabled={busy}
        aria-label={tr('New supplement recipe', '新建补剂配方')}
        onClick={onAddSupplement}>
        <Plus size={15} /><span>{tab === 'all' ? tr('Supplement', '新建补剂') : tr('New supplement recipe', '新建补剂配方')}</span>
      </button>}
    </div>
    {notice && <p className="feedback" role="status">{notice}</p>}
    {receipt}
    {emptyInTab && <div className="empty">
      <span className="empty-mark" aria-hidden="true"><LogIcon icon="usuals" size={26} /></span>
      <p>{tr(
        'Save meals, drinks or supplements you have often to log them in one tap. You can also tap “Save as usual” inside any logged entry.',
        '把常吃的餐食、饮品或补剂存为常用，点一下就能记录；也可以在任意已记记录的详情页一键「存为常用」。',
      )}</p>
    </div>}
    {showMeals && <section className="stack">
      {tab === 'all' && <h2>{tr('Meals & foods', '常用餐食')}</h2>}
      <div className="settings-list">
        {meals.map(meal => <div className="usual-card setting" key={meal.id}>
          <LogIcon icon="food" size={19} />
          <span className="shortcut-copy">
            <strong className="shortcut-name">{meal.name}</strong>
            <small className="shortcut-meta">{mealMeta(meal, lang, tr)}</small>
          </span>
          <div className="usual-actions row">
            <button type="button" className="text" disabled={busy}
              onClick={() => logNow(meal.name, meal.items)}>
              <Plus size={15} />{tr('Log', '记一笔')}
            </button>
            <button type="button" className="icon" aria-label={tr('Edit ', '编辑 ') + meal.name} disabled={busy}
              onClick={() => onEditMeal(meal, setNotice)}>
              <Pencil size={16} />
            </button>
          </div>
        </div>)}
      </div>
    </section>}
    {showDrinks && <section className="stack">
      {tab === 'all' && <h2>{tr('Drinks', '常用饮品')}</h2>}
      <div className="settings-list">
        {drinks.map(tag => <div className="usual-card setting" key={tag.id}>
          <LogIcon icon="drinks" size={19} />
          <span className="shortcut-copy">
            <strong className="shortcut-name">{tag.name}</strong>
            <small className="shortcut-meta">{drinkMeta(tag, tr)}</small>
          </span>
          <div className="usual-actions row">
            <button type="button" className="text" disabled={busy || !canSaveDrink(tag)}
              onClick={() => logNow(tag.name, [drinkPreset(tag)])}>
              <Plus size={15} />{tr('Log', '记一笔')}
            </button>
            <button type="button" className="icon" aria-label={tr('Edit ', '编辑 ') + tag.name} disabled={busy}
              onClick={() => onEditDrink(tag, setNotice)}>
              <Pencil size={16} />
            </button>
          </div>
        </div>)}
      </div>
    </section>}
    {showSupps && <section className="stack">
      {tab === 'all' && <h2>{tr('Supplements', '常用补剂')}</h2>}
      <div className="settings-list">
        {supplements.map(({ kind, recipe }) => {
          const info = supplementMeta(kind, recipe, lang, tr);
          return <div className="usual-card setting" key={recipe.id}>
            <LogIcon icon="supplements" size={19} />
            <span className="shortcut-copy">
              <strong className="shortcut-name">{info.item.name}</strong>
              <small className="shortcut-meta">{info.text}{!info.ready && ` · ${tr('Draft', '草稿')}`}</small>
            </span>
            <div className="usual-actions row">
              {info.ready && <button type="button" className="text" disabled={busy}
                onClick={() => logNow(info.item.name, [info.item])}>
                <Plus size={15} />{tr('Log', '记一笔')}
              </button>}
              <button type="button" className="icon" aria-label={tr('Edit ', '编辑 ') + info.item.name} disabled={busy}
                onClick={() => onOpenSupplement(kind, recipe.id)}>
                <Pencil size={16} />
              </button>
            </div>
          </div>;
        })}
      </div>
    </section>}
    <Meta>{tr('Saved usuals never log intake until you tap Log.', '常用项目只有在你点「记一笔」时才会计入当天记录。')}</Meta>
  </section>;
}
