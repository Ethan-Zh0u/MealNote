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

// Use the same rounding tolerance for labels, recipes and estimates. The
// mass test only applies when the reference weight is known, never to mL.
export function plausibleValues(values, size, unit = 'g') {
  if (!values) return false;
  if (validAmount(values.carbs) && validAmount(values.sugar) && values.sugar > values.carbs + .5) return false;
  if (!(size > 0)) return true;
  if ((values.kcal ?? 0) > size * 9.5) return false;
  if (unit !== 'g') return true;
  const macros = ['protein','carbs','fat'].reduce((sum,key) => sum + (values[key] ?? 0), 0);
  return macros <= size * 1.03 && ['sugar','fiber','creatine'].every(key => (values[key] ?? 0) <= size * 1.03);
}

export function plausibleItem(item) {
  if (item.label?.values && !plausibleValues(item.label.values, 100, item.label.basis)) return false;
  const unit = amountUnit(item);
  const byUnit = item.kind === 'supplement' && unit !== 'g';
  const basis = byUnit ? 1 : item.nutritionBasis ?? item.served;
  const size = byUnit ? item.gramsPerUnit : basis;
  const values = basis > 0 ? intake(item, basis) : item.nutrition ?? {};
  return plausibleValues(values, size, byUnit ? 'g' : unit);
}

export function intake(item, consumed = item.consumed) {
  const reference = item.nutritionBasis ?? item.served;
  const ratio = consumed === 0 ? 0 : validAmount(consumed) && reference > 0 ? consumed / reference :
    consumed == null && validAmount(item.servingFraction) ? item.servingFraction : null;
  return Object.fromEntries(nutrients.map(([key]) => {
    if (key === 'fluid') return [key, ['drink', 'water'].includes(item.kind) && amountUnit(item) === 'mL' ? consumed ?? null : 0];
    const label = item.label?.values?.[key];
    if (key === 'caffeine' && !(validAmount(label) && item.label?.basis === amountUnit(item)) && validAmount(item.fixedCaffeine) && validAmount(consumed) && item.served > 0) {
      return [key, item.fixedCaffeine * consumed / (item.caffeineBasis || item.served)];
    }
    const labelAmount = item.label?.basis === amountUnit(item) ? consumed
      : item.kind === 'supplement' && item.label?.basis === 'g' && item.gramsPerUnit > 0 && validAmount(consumed)
        ? consumed * item.gramsPerUnit : null;
    let value = item.nutrition?.[key];
    if (validAmount(label) && validAmount(labelAmount)) return [key, label * labelAmount / 100];
    if (!validAmount(value)) value = null;
    return [key, ratio === 0 ? 0 : ratio === null || value == null ? null : value * ratio];
  }));
}

export function servingNutrition(item) {
  const basis = item.nutritionBasis ?? item.served;
  if (!(basis > 0 && item.served > 0) || basis === item.served) return item.nutrition ?? {};
  const scale = item.served / basis;
  return Object.fromEntries(Object.entries(item.nutrition ?? {}).map(([key, value]) =>
    [key, validAmount(value) ? value * scale : value]));
}

export function summarize(records) {
  const confirmed = records.filter(record => !record.pending).flatMap(recordItems)
    .filter(item => item.consumed != null || validAmount(item.servingFraction));
  const values = confirmed.map(item => intake(item));
  // Food and dry powder are outside the drink log. Counting their zero as a
  // measurement would turn an unmeasured coffee into a misleading 0 mL.
  const fluids = values.filter((_, index) => ['water', 'drink'].includes(confirmed[index].kind));
  // A glass of plain water must not make an unmeasured meal appear to have
  // zero protein, sugar, etc. Keep true zeroes on foods and labelled drinks.
  const nutrition = values.filter((_, index) => confirmed[index].kind !== 'water');
  return Object.fromEntries(nutrients.map(([key]) => {
    const eligible = key === 'fluid' ? fluids : nutrition.length ? nutrition : values;
    const known = eligible.map(value => value[key]).filter(value => value !== null);
    return [key, {
      value: !known.length && eligible.length ? null : known.reduce((total, n) => total + n, 0),
      known: known.length,
      total: eligible.length,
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
  const lines = text.normalize('NFKC').replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
    .replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2')
    .replace(/[,、;]\s*(?=[a-z\u4e00-\u9fff])/gi, '\n').split(/\r?\n/);
  // A net weight can share a line with the serving size. Ignore the package
  // weight itself, and decline to choose between different table columns.
  const header = lines.join('\n').replace(/(?:净含量|净重|net (?:wt\.?|weight|contents))\s*:?\s*\d+(?:\.\d+)?\s*(克|g\b|mL\b|毫升)/gi, ' ');
  const servings = [...header.matchAll(/(?:每份|serving size|per serving)\s*:?\s*(?:\d+(?:\.\d+)?\s*(?:scoops?|pieces?|packets?|勺|袋|个)\s*)?\(?\s*(\d+(?:\.\d+)?)\s*(克|g\b|mL\b|毫升)/gi)];
  const columns = [...header.matchAll(/(?:每\s*|per\s*|^\s*)100\s*(毫升|克|mL\b|g\b)/gim)];
  const [serving] = servings;
  const [per100] = columns;
  const basisUnit = per100?.[1] ?? serving?.[2];
  const unitOf = unit => /ml|毫升/i.test(unit) ? 'mL' : 'g';
  const basis = basisUnit ? unitOf(basisUnit) : fallback;
  const denominator = per100 ? 100 : Number(serving?.[1]);
  const ambiguous = columns.some(m => unitOf(m[1]) !== basis) ||
    servings.some(m => Number(m[1]) !== denominator || unitOf(m[2]) !== basis) ||
    Boolean(per100 && /每份|per serving|serving size/i.test(header) && !serving);
  const groups = {
    kcal: /能量|热量|energy|calories/i, protein: /蛋白(?:质)?(?!粉)|protein(?! powder)/i,
    carbs: /碳水(?:化合物)?|carbohydrates?|\bcarbs?\b/i, fat: /(?<!饱和)脂肪|(?:^|\s)(?:total\s+)?fat\b/i,
    sugar: /(?<![无低乳蔗葡果代多加])糖|(?<!added )\bsugars?\b/i, fiber: /纤维|fib(?:er|re)/i, sodium: /钠|sodium/i,
    caffeine: /咖啡因|caffeine/i, creatine: /肌酸|creatine/i,
  };
  const values = {};
  let conflicting = !!serving && !(Number(serving[1]) > 0 && Number(serving[1]) <= 5000);
  for (const [key, pattern] of Object.entries(groups)) {
    for (const original of lines) {
      // OCR often returns the total and its subcategories on the same line.
      const line = key === 'fat' ? original.replace(/(?:饱和|反式)\s*脂肪(?:酸)?|(?:\w*saturated|trans)\s+fat\b/gi,' ') : original;
      for (const match of line.matchAll(new RegExp(pattern.source,'gi'))) {
        // Match the value attached to this nutrient. Scanning arbitrarily far
        // ahead would turn "Protein — Carbohydrates 60 g" into 60 g of both.
        const tail = line.slice(match.index + match[0].length).replace(/^\s*(?:含量|含|为)?\s*:?\s*/, '');
        if (/^[-−]\s*\d/.test(tail)) conflicting = true;
        let value = (key === 'kcal' && /calories/i.test(match[0]) && /^\d+(?:\.\d+)?\s*$/.test(tail)
          ? tail + ' kcal' : tail).match(/^(\d+(?:\.\d+)?)\s*(kJ|kcal|千焦|千卡|大卡|mg|毫克|g|克)(?![a-z])/i);
        if (key === 'kcal' && /^(kJ|千焦)$/i.test(value?.[2])) {
          const printed = tail.slice(value[0].length).match(/^\s*[/\(]?\s*(\d+(?:\.\d+)?)\s*(kcal|千卡|大卡)(?![a-z])/i);
          if (printed) {
            // Allow rounded package values, but not contradictory energy columns.
            const converted = Number(value[1]) / 4.184;
            if (Math.abs(converted - Number(printed[1])) > Math.max(2, converted * .05)) conflicting = true;
            value = printed;
          }
        }
        if (!value) continue;
        const [, digits, unit] = value;
        const energyUnit = /^(kj|kcal|千焦|千卡|大卡)$/i.test(unit);
        if (!validAmount(Number(digits)) || (key === 'kcal') !== energyUnit) {
          conflicting = true;
          continue;
        }
        const inMg = /^(mg|毫克)$/i.test(unit);
        const expectsMg = key === 'sodium' || key === 'caffeine';
        const n = Number(digits) * (denominator > 0 ? 100 / denominator : 1) * (/^(kj|千焦)$/i.test(unit) ? 1 / 4.184 : key === 'kcal' ? 1 : expectsMg ? (inMg ? 1 : 1000) : (inMg ? 0.001 : 1));
        if (values[key] != null && Math.abs(values[key]-n) > (key === 'kcal' ? 1 : .01)) conflicting = true;
        values[key] = n;
      }
    }
  }
  const invalid = ambiguous || conflicting || !plausibleValues(values, denominator > 0 ? 100 : null, basis);
  return { basis, values, ...(invalid && { invalid:true }), confirmed: !invalid && denominator > 0 && denominator <= 5000 &&
    Object.keys(values).length > 0 && Object.values(values).every(validAmount),
    servingSize: serving && !ambiguous ? denominator : null };
}

export function isHypothetical(question) {
  return /如果|假如|假设|要是|打算|计划|明天|应该|是否|会怎样|会怎么样|会不会|要不要|值不值得|\b(?:if|should|what happens|tomorrow|planning to|suppose)\b/i.test(question);
}

export function proposedChange(question, item) {
  const q = question.trim();
  if (!q || isHypothetical(q) || /[?？]|如果|假如|想要|打算|没吃|没喝|能不能|应该|是否|多少|怎么|吗|^if\b|\b(?:would|could|should|how|did|haven't|didn't)\b/i.test(q)) return null;
  const unit = amountUnit(item);
  const noNumberFinished = /^(?:我)?(?:把)?(?:刚刚|刚才|也|又)?(?:剩下的|剩下的半[杯瓶份碗个]|剩下半[杯瓶份碗个]|剩下那半[杯瓶份碗个])(?:也|都)?(?:吃完了|喝完了|吃了|喝了)[。！!]*$|^i (?:finished|ate|drank) (?:the rest|the other half)[!.]*$/i.test(q);
  const numberUnit = unit === 'mL' ? '(?:m[lL]|毫升)' : unit === 'g' ? '(?:g|克)' : ({ '勺': '(?:勺|scoops?)', scoop: '(?:勺|scoops?)', '袋': '(?:袋|packets?)', packet: '(?:袋|packets?)' }[unit] ?? '(?:份|servings?)');
  const measured = q.match(new RegExp(`^(?:我)?(?:实际|其实|刚才)?(?:只)?(?:吃了|喝了|喝下了|吃下了|i (?:ate|drank))\\s*(\\d+(?:\\.\\d+)?)\\s*${numberUnit}(?:[，,、 ]*剩(?:下)?了?\\s*(\\d+(?:\\.\\d+)?)\\s*${numberUnit})?[。！!.]*$`, 'i'));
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
  if (!validAmount(consumed) || consumed > (unit === 'g' || unit === 'mL' ? 5000 : 20)) return null;
  const nextServed = item.kind === 'supplement' && unit !== 'g' ? 1 : item.kind === 'water'
    ? consumed
    : (served != null && validAmount(served) ? Math.max(served, consumed) : served);
  return { ...item, served: nextServed,
    ...(item.measuredGrams != null && {measuredGrams:undefined}),
    ...(validAmount(item.fixedCaffeine) ? { caffeineBasis: item.caffeineBasis ?? item.served } : {}),
    consumed, servingFraction: null, nutritionBasis: item.nutritionBasis ?? item.served };
}
