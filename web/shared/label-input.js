import { amount, fields, plausibleValues, validAmount } from './nutrition.js';
import { supplementTypes } from './supplements.js';

const groups = {
  food: ['kcal', 'protein'],
  drink: ['kcal', 'caffeine'],
};

export function primaryFields(kind) {
  return supplementTypes[kind]?.required ?? groups[kind] ?? groups.food;
}

export function nutrientValues(input) {
  const next = {};
  for (const [key] of fields) {
    const value = amount(input?.[key]);
    if (value == null) continue;
    if (!validAmount(value)) return null;
    next[key] = value;
  }
  return next;
}

// Labels are stored per 100 g or per 100 mL. Serving weights are metadata,
// never an intake. A partial label may supplement an existing manual recipe.
export function labelFromInput({ basis, values, servingSize, text = '' }) {
  const size = servingSize == null ? 100 : amount(servingSize);
  const valid = nutrientValues(values);
  if (!['g', 'mL'].includes(basis) || !(size > 0 && size <= 5000) || !valid || !Object.keys(valid).length) return null;
  const normalized = {};
  for (const [key, value] of Object.entries(valid)) {
    const computed = value * 100 / size;
    if (!validAmount(computed)) return null;
    normalized[key] = computed;
  }
  if (!plausibleValues(normalized, 100, basis)) return null;
  return { basis, values: normalized, text: text.slice(0, 1000), ...(servingSize != null ? { servingSize: size } : {}) };
}

export function perServing(values, units = 1) {
  const valid = nutrientValues(values);
  if (!valid || !Object.keys(valid).length || !(units > 0 && units <= 20)) return null;
  return Object.fromEntries(Object.entries(valid).map(([key, value]) => [key, value / units]));
}

export function valuesForServing(label) {
  if (!(label?.servingSize > 0)) return label?.values ?? {};
  return Object.fromEntries(Object.entries(label.values ?? {}).filter(([, value]) => validAmount(value))
    .map(([key, value]) => [key, Number((value * label.servingSize / 100).toFixed(6))]));
}
