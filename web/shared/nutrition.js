export const nutrients = [
  ['kcal', 'Calories', 'kcal'],
  ['protein', 'Protein', 'g'],
  ['carbs', 'Carbs', 'g'],
  ['fat', 'Fat', 'g'],
  ['sugar', 'Sugar', 'g'],
  ['fiber', 'Fiber', 'g'],
  ['sodium', 'Sodium', 'mg'],
  ['caffeine', 'Caffeine', 'mg'],
  ['creatine', 'Creatine', 'g'],
  ['fluid', 'Fluid', 'mL'],
];

export const fields = nutrients.filter(([key]) => key !== 'fluid');
export const recordItems = record => record.items?.length ? record.items : [record];
export const amountUnit = item => item.unit ?? (['drink', 'water'].includes(item.kind) ? 'mL' : 'g');
export const amount = value => value === '' || value == null ? null : Number(value);
export const validAmount = n => Number.isFinite(n) && n >= 0 && n <= 100_000;
export const roundAmount = n => (Number.isFinite(n) ? Math.round(n * 10) / 10 : n);

export function intake(item, consumed = item.consumed) {
  const reference = item.nutritionBasis ?? item.served;
  const ratio = consumed === 0 ? 0 : validAmount(consumed) && reference > 0 ? consumed / reference :
    consumed == null && validAmount(item.servingFraction) ? item.servingFraction : null;
  return Object.fromEntries(nutrients.map(([key]) => {
    if (key === 'fluid') return [key, ['drink', 'water'].includes(item.kind) ? consumed ?? null : 0];
    if (key === 'caffeine' && validAmount(item.fixedCaffeine) && validAmount(consumed) && item.served > 0) {
      return [key, item.fixedCaffeine * consumed / item.served];
    }
    const label = item.label?.values?.[key];
    const labelAmount = item.label?.basis === amountUnit(item) ? consumed
      : item.kind === 'supplement' && item.label?.basis === 'g' && item.gramsPerUnit > 0 && validAmount(consumed)
        ? consumed * item.gramsPerUnit : null;
    let value = item.nutrition?.[key];
    if (validAmount(label) && validAmount(labelAmount)) return [key, label * labelAmount / 100];
    if (!validAmount(value)) value = null;
    return [key, ratio === 0 ? 0 : ratio === null || value == null ? null : value * ratio];
  }));
}

export function summarize(records) {
  const confirmed = records.filter(record => !record.pending).flatMap(recordItems)
    .filter(item => item.consumed != null || validAmount(item.servingFraction));
  const values = confirmed.map(item => intake(item));
  return Object.fromEntries(nutrients.map(([key]) => {
    const known = values.map(value => value[key]).filter(value => value !== null);
    return [key, {
      value: !known.length && confirmed.length ? null : known.reduce((total, n) => total + n, 0),
      known: known.length,
      total: confirmed.length,
    }];
  }));
}

export function comparePortion(item, proposed) {
  const before = intake(item);
  const after = intake(item, proposed);
  return Object.fromEntries(nutrients.map(([key]) => [
    key, { before: before[key], after: after[key], delta: before[key] == null || after[key] == null ? null : after[key] - before[key] },
  ]));
}

export function waterRange(kilograms) {
  const kg = amount(kilograms);
  if (!validAmount(kg) || kg === 0 || kg > 500) return null;
  const low = Math.round(kg * 19 / 50) * 50;
  const high = Math.round(kg * 22 / 50) * 50;
  return { low, high, goal: Math.round((low + high) / 2) };
}

export function readLabel(text, fallback = 'g') {
  const lines = text.replace(/[,，]/g, '').split(/\r?\n/);
  const basis = /(?:每|per\s*)?100\s*(?:毫升|m[lL])\b|每\s*100\s*毫升/i.test(text) ? 'mL'
    : /(?:每|per\s*)?100\s*(?:克|g)\b|每\s*100\s*克/i.test(text) ? 'g' : fallback;
  const groups = {
    kcal: /能量|热量|energy|calories/i, protein: /蛋白质|protein/i,
    carbs: /碳水|carbohydrate/i, fat: /(?<!饱和)脂肪|(?:^|\s)(?:total\s+)?fat\b/i,
    sugar: /糖|sugars?/i, fiber: /纤维|fib(?:er|re)/i, sodium: /钠|sodium/i,
    caffeine: /咖啡因|caffeine/i, creatine: /肌酸|creatine/i,
  };
  const values = {};
  for (const [key, pattern] of Object.entries(groups)) {
    for (const line of lines) {
      const match = line.match(pattern);
      if (!match) continue;
      const value = line.slice(match.index + match[0].length).match(/(\d+(?:\.\d+)?)\s*(kJ|kcal|千焦|千卡|大卡|mg|毫克|g|克)(?![a-z])/i);
      if (!value || !validAmount(Number(value[1]))) continue;
      const [, digits, unit] = value;
      if (key === 'kcal' && !/^(kj|kcal|千焦|千卡|大卡)$/i.test(unit)) continue;
      if (key !== 'kcal' && !/^(mg|毫克|g|克)$/i.test(unit)) continue;
      const inMg = /^(mg|毫克)$/i.test(unit);
      const expectsMg = key === 'sodium' || key === 'caffeine';
      values[key] = Number(digits) * (/^(kj|千焦)$/i.test(unit) ? 1 / 4.184 : key === 'kcal' ? 1 : expectsMg ? (inMg ? 1 : 1000) : (inMg ? 0.001 : 1));
      break;
    }
  }
  return { basis, values, confirmed: /100\s*(毫升|克|m[lL]|g\b)/i.test(text) };
}

export function isHypothetical(question) {
  return /如果|假如|假设|要是|打算|计划|明天|应该|是否|会怎样|会怎么样|会不会|要不要|值不值得|\b(?:if|should|what happens|tomorrow|planning to|suppose)\b/i.test(question);
}

export function proposedChange(question, item) {
  const q = question.trim();
  if (!q || isHypothetical(q) || /[?？]|如果|假如|想要|打算|没吃|没喝|能不能|应该|是否|多少|怎么|吗|^if\b|\b(?:would|could|should|how|did|haven't|didn't)\b/i.test(q)) return null;
  const unit = amountUnit(item);
  const noNumberFinished = /^(?:我)?(?:把)?(?:刚刚|刚才|也|又)?(?:剩下的|剩下的半[杯瓶份碗个]|剩下半[杯瓶份碗个]|剩下那半[杯瓶份碗个])(?:也|都)?(?:吃完了|喝完了|吃了|喝了)[。！!]*$|^i (?:finished|ate|drank) (?:the rest|the other half)[!.]*$/i.test(q);
  const numberUnit = unit === 'mL' ? '(?:m[lL]|毫升)' : unit === 'g' ? '(?:g|克)' : '(?:份|勺|袋)';
  const measured = q.match(new RegExp(`^(?:我)?(?:只)?(?:吃了|喝了|喝下了|吃下了|i (?:ate|drank))\\s*(\\d+(?:\\.\\d+)?)\\s*${numberUnit}(?:[，,、 ]*剩(?:下)?了?\\s*(\\d+(?:\\.\\d+)?)\\s*${numberUnit})?[。！!.]*$`, 'i'));
  const leftoverOnly = q.match(new RegExp(`^(?:还)?剩(?:下)?了?\\s*(\\d+(?:\\.\\d+)?)\\s*${numberUnit}[。！!.]*$`, 'i'));
  let served = item.served;
  let consumed;
  if (noNumberFinished && validAmount(served)) consumed = served;
  const extra = q.match(new RegExp(`^(?:我)?(?:又|再)(?:吃了|喝了)\\s*(\\d+(?:\\.\\d+)?)\\s*${numberUnit}[。！!.]*$`, 'i'));
  if (extra && validAmount(item.consumed)) consumed = item.consumed + Number(extra[1]);
  const pieces = q.match(/^一(?:包|袋|盒)\s*(\d+)\s*(?:颗|个|块|片)\s*[，,、 ]*(?:我)?吃了\s*(\d+)\s*(?:颗|个|块|片)[。！!]*$/);
  if (pieces && Number(pieces[1]) > 0 && validAmount(served)) consumed = served * Number(pieces[2]) / Number(pieces[1]);

  if (/^(?:我)?(?:刚才|其实)?(?:只|就)?(?:吃了|喝了)(?:一半|半[杯瓶份碗个])[。！!]*$|^i (?:only )?(?:ate|drank) half(?: (?:of )?(?:it|the (?:cup|meal)))?[!.]*$/i.test(q)) {
    if (served == null) return { ...item, consumed: null, servingFraction: 0.5 };
    consumed = served / 2;
  }
  if (measured) {
    consumed = roundAmount(Number(measured[1]));
    if (measured[2]) served = roundAmount(consumed + Number(measured[2]));
  }
  if (leftoverOnly && validAmount(served)) consumed = roundAmount(served - Number(leftoverOnly[1]));
  if (validAmount(consumed)) consumed = roundAmount(consumed);
  if (!validAmount(consumed)) return null;
  const nextServed = item.kind === 'water'
    ? consumed
    : (served != null && validAmount(served) ? Math.max(served, consumed) : served);
  return { ...item, served: nextServed,
    consumed, servingFraction: null, nutritionBasis: item.nutritionBasis ?? item.served };
}
