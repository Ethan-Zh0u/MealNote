import { drinks, foods } from './catalog.js';
import { countedFood, matchesFood } from './portion-text.js';
import { supplementTypes } from './supplements.js';

// Corrections, scoped reads and model context must agree on aliases. An
// edited product name must not inherit the original catalogue aliases.
const aliases = new Map([
  ['56205008',['米饭','rice']], ['31103010',['煮鸡蛋','白煮蛋','鸡蛋','egg','eggs','boiled eggs']],
  ['11111000',['牛奶','纯牛奶','milk']], ['63101000',['apples']], ['63107010',['bananas']],
  ['51300110',['whole wheat bread']],
  ['builtin-americano',['美式','冰美式','热美式','iced americano']],
  ['builtin-latte',['拿铁咖啡','冰拿铁','热拿铁','iced latte']],
]);

export const byName = new Map();
for (const item of [...foods, ...drinks]) {
  for (const name of [item.name.toLowerCase(), item.nameZh, ...(aliases.get(item.id) ?? [])]) byName.set(name, item);
}

export function matchesCatalogItem(item, name) {
  return !!item.presetId && byName.get(name)?.id === item.presetId &&
    byName.get(item.name?.toLowerCase())?.id === item.presetId;
}

export function matchesSearch(option, query) {
  return !query || [option.name,option.nameZh,...(aliases.get(option.id) ?? [])]
    .some(name => name?.toLowerCase().includes(query));
}

const clean = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
export function isNamed(item, name) {
  if (!name || clean(item.name) === name || matchesCatalogItem(item, name)) return true;
  if (item.kind === 'water' && ['水','白水','纯水','water','plain water'].includes(name)) return true;
  if (item.kind==='drink' && ['coke','可乐','cola'].includes(name) &&
      /可乐|\b(?:coke|cola)\b/i.test(item.name)) return true;
  const category = supplementTypes[item.sportsKind];
  if (category && [category.zh[0],clean(category.en[0])].includes(name)) return true;
  const plain = countedFood(item.name)?.name;
  return matchesFood(name,clean(plain || item.name));
}
