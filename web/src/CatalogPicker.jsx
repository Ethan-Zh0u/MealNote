import React, { useState } from 'react';
import { ChevronDown, Plus, Search } from 'lucide-react';
import { catalogItem, drinkChoices, everydayCount, foodChoices, matchesSearch } from '../shared/catalog-entry.js';
import { drinkPreset } from '../shared/journal-context.js';
import { AskMark } from './AskMark.jsx';
import { catalogName, useI18n } from './i18n.js';

export const blankItem = kind => ({
  id: crypto.randomUUID(), kind, name: '', served: null, consumed: null, nutrition: {}, source: 'manual',
});

export function CatalogPicker({ kind, setKind, filter, setFilter, tags, choose, mixed, standalone, shortcuts, ask }) {
  const { lang, tr } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const query = filter.trim().toLowerCase();
  const drink = kind === 'drink';
  const options = drink ? drinkChoices : foodChoices;
  const matching = option => matchesSearch(option, query);
  const short = !query && !expanded;
  // The standalone drink screen already has a My drinks section.
  const saved = (drink && !standalone || query) ? tags.filter(matching) : [];
  const results = short ? options.slice(0, everydayCount) : options.filter(matching);
  // A search can find a familiar item even from the other tab. Keep the
  // catalogue unit for the result so a drink is still measured in mL.
  if (query) {
    for (const item of drink ? foodChoices : drinkChoices) {
      if (matching(item) && !results.includes(item)) results.push(item);
    }
  }
  const empty = !saved.length && !results.length;
  return <div className="sheet stack food-picker">
    {mixed && <div className="segments" role="group" aria-label={tr('Add item', '添加项目')}>
      <button aria-pressed={!drink} onClick={() => { setKind('food'); setFilter(''); }}>{tr('Food', '食物')}</button>
      <button aria-pressed={drink} onClick={() => { setKind('drink'); setFilter(''); }}>{tr('Drink', '饮品')}</button>
    </div>}
    <label className="catalog-search">
      <Search size={18} aria-hidden="true" />
      <input type="search" aria-label={tr('Search food or drinks', '搜索食物或饮品')}
        placeholder={drink ? tr('Find a drink', '搜索饮品') : tr('Find a food', '搜索食物')}
        maxLength={100} value={filter} onChange={e => setFilter(e.target.value)} />
    </label>
    {!query && shortcuts}
    {empty && <div className="catalog-miss" role="status">
      <small>{tr('No saved or built-in match.', '常用和食物库里没有找到。')}</small>
      {ask && <button className="text" type="button" onClick={() => ask(filter.trim(), kind)}>
        <AskMark />{tr('Estimate with Ask AI', '用 Ask AI 估算')}
      </button>}
    </div>}
    {!empty && <div className="chips">
      {saved.map(tag => <button key={'tag-' + tag.id} onClick={() => choose(drinkPreset(tag))}>
        {tag.name}{tag.served > 0 && ' · ' + tag.served + ' mL'}</button>)}
      {results.map(option =>
        <button key={option.id} onClick={() => choose(catalogItem(option, lang))}>{catalogName(option, lang)}</button>)}
    </div>}
    <div className="row catalog-actions">
      <button className="text" onClick={() => choose({ ...blankItem(kind), name: filter.trim() })}>
        <Plus size={17} />{filter.trim() ? tr('Add ', '手填 ') + filter.trim() : tr('Enter manually', '手动填写')}</button>
      {options.length > everydayCount && !query && <button className="text" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? tr('Show less', '收起') : drink ? tr('All drinks', '全部饮品') : tr('All foods', '全部食物')}<ChevronDown size={16} />
      </button>}
    </div>
  </div>;
}
