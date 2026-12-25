const scalarFields = ['weight', 'waterGoal', 'customWater', 'kcalGoal', 'proteinGoal'];
const lists = ['tags', 'meals', 'skills'];
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const time = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
const entries = (profile, list) => Array.isArray(profile?.[list]) ? profile[list] : [];
const byId = (profile, list) => new Map(entries(profile, list).filter(item => item?.id).map(item => [item.id, item]));

// Older exports identified a drink only by name and cup size. Assign the
// same short ID on both devices before comparing, renaming or deleting it.
export function withShortcutIds(profile) {
  const needsTags = entries(profile, 'tags').some(tag => tag && !tag.id);
  const needsMeals = entries(profile, 'meals').some(meal => meal && !meal.id);
  if (!needsTags && !needsMeals) return profile;
  let next = profile;
  if (needsTags) {
    const used = new Set(byId(next, 'tags').keys());
    const tags = next.tags.map(tag => {
      if (!tag || tag.id) return tag;
      let key = 2166136261;
      for (const ch of JSON.stringify([tag.name, tag.served])) key = Math.imul(key ^ ch.codePointAt(0), 16777619);
      const base = 'legacy-drink-' + (key >>> 0).toString(36);
      let id = base;
      for (let index = 2; used.has(id); index++) id = base + '-' + index;
      used.add(id);
      return { ...tag, id };
    });
    next = { ...next, tags };
  }
  if (needsMeals) {
    const used = new Set(byId(next, 'meals').keys());
    const meals = next.meals.map(meal => {
      if (!meal || meal.id) return meal;
      let key = 2166136261;
      for (const ch of JSON.stringify([meal.name, meal.items?.length ?? 0])) key = Math.imul(key ^ ch.codePointAt(0), 16777619);
      const base = 'legacy-meal-' + (key >>> 0).toString(36);
      let id = base;
      for (let index = 2; used.has(id); index++) id = base + '-' + index;
      used.add(id);
      return { ...meal, id };
    });
    next = { ...next, meals };
  }
  return next;
}

// Retain the edit time of untouched fields. A timestamp with no corresponding
// item is a removal, so reconnecting an offline device cannot revive a shortcut.
export function stampProfile(before, next, updatedAt, previousAt) {
  if (!next || typeof next !== 'object') return next;
  before = withShortcutIds(before);
  next = withShortcutIds(next);
  const times = { ...before?.fieldTimes };
  function compare(key, previous, value) {
    if (!same(previous, value)) times[key] = updatedAt;
    else if (value !== undefined && !time(times[key])) times[key] = time(previousAt) || updatedAt;
  }
  for (const key of scalarFields) compare(key, before?.[key], next[key]);
  for (const list of lists) {
    const older = byId(before, list);
    const newer = byId(next, list);
    for (const id of new Set([...older.keys(), ...newer.keys()])) compare(list + '/' + id, older.get(id), newer.get(id));
  }
  return Object.keys(times).length ? { ...next, fieldTimes: times } : next;
}

function mergeProfile(older, newer) {
  if (!older.value || !newer.value || (!older.value.fieldTimes && !newer.value.fieldTimes)) return newer.value;
  const a = withShortcutIds(older.value), b = withShortcutIds(newer.value);
  const times = { ...b.fieldTimes };
  const result = { ...b, fieldTimes: times };
  function pick(key, first, last) {
    const t1 = time(a.fieldTimes?.[key]) || (first !== undefined ? older.updatedAt : 0);
    const t2 = time(b.fieldTimes?.[key]) || (last !== undefined ? newer.updatedAt : 0);
    if (t1 || t2) times[key] = Math.max(t1, t2);
    return t1 > t2 || (t1 === t2 && first === undefined && t1 > 0) ? first : last;
  }
  for (const key of scalarFields) {
    const value = pick(key, a[key], b[key]);
    if (value !== undefined) result[key] = value;
    else delete result[key];
  }
  for (const list of lists) {
    const oldItems = byId(a, list), newItems = byId(b, list);
    const ids = new Set([...newItems.keys(), ...oldItems.keys()]);
    for (const profile of [a, b]) {
      for (const key of Object.keys(profile.fieldTimes ?? {})) {
        if (key.startsWith(list + '/')) ids.add(key.slice(list.length + 1));
      }
    }
    if (!ids.size) continue;
    const selected = [];
    for (const id of ids) {
      const item = pick(list + '/' + id, oldItems.get(id), newItems.get(id));
      if (item) selected.push(item);
    }
    // Preserve entries from older imports that have no stable ID.
    result[list] = selected.concat(entries(b, list).filter(item => !item?.id));
  }
  return result;
}

const turnId = turn => String(turn.id ?? JSON.stringify([turn.date, turn.question, turn.answer]));
export function closePrompt(turns, sourceTurn) {
  return !sourceTurn ? turns : turns.map(turn=>turn.id === sourceTurn
    ? { ...turn, completed:true, quickReplies:[] } : turn);
}

// A device with a fast clock can put an already visible reply *after* the
// reset. Keep only its ID and date, never the text, so an unseen reply in
// that same interval still arrives. Older exports may only have a date.
const resetKey = turn => turn.id == null ? 'date/' + turn.date : 'id/' + turn.id;
function resetExceptions(clearedAt, ...groups) {
  const seen = new Map();
  for (const group of groups) {
    if (!Array.isArray(group)) continue;
    for (const turn of group) {
      if (time(turn?.date) <= clearedAt) continue;
      const key = resetKey(turn);
      if (seen.get(key)?.date >= turn.date) continue;
      seen.set(key, { id: turn.id ?? null, date: turn.date });
    }
  }
  return seen;
}

export function resetChat(chat, now = Date.now()) {
  const clearedAt = Math.max(now, time(chat.clearedAt));
  const seen = resetExceptions(clearedAt, chat.clearedAhead, chat.turns);
  return { turns: [], task: null, clearedAt, ...(seen.size && { clearedAhead: [...seen.values()] }) };
}

export function mergeChat(older, newer) {
  if (!Array.isArray(older?.turns) || !Array.isArray(newer?.turns)) return newer;
  // A daily chat also reads earlier per-view history. Preserve its reset
  // across subsequent replies and late syncs, without dropping newer turns.
  const clearedAt = Math.max(time(older.clearedAt), time(newer.clearedAt));
  if (!clearedAt && !newer.turns.length) return newer;
  const seen = clearedAt && resetExceptions(clearedAt, newer.clearedAhead, older.clearedAhead);
  const turns = new Map();
  for (const turn of [...older.turns, ...newer.turns]) {
    if (!turn || typeof turn !== 'object' || (clearedAt && (time(turn.date) <= clearedAt || seen.has(resetKey(turn))))) continue;
    const id = turnId(turn);
    // A later reply on a second device can still contain the old fallback
    // buttons after the original device has saved that drink.
    const existing = turns.get(id);
    if (turn.notFoundDrink && existing?.isActionLog) continue;
    turns.set(id, existing?.completed && !turn.completed ? { ...turn, completed:true, quickReplies:[] } : turn);
  }
  const recent = [...turns.values()].sort((a,b) =>
    (a.date ?? 0) - (b.date ?? 0) || turnId(a).localeCompare(turnId(b))).slice(-24);
  const source = newer.task?.sourceTurn;
  const closed = source && !recent.some(turn=>turn.id===source && !turn.completed);
  const result = { ...newer, turns:recent, ...(clearedAt && { clearedAt }), ...(closed && {task:null}) };
  if (seen?.size) result.clearedAhead = [...seen.values()];
  else delete result.clearedAhead;
  return result;
}

// When timestamps tie, the stored version wins a conflict on the same field.
// Independent fields and turns can still be added to it.
export function mergeSetting(key, incoming, stored) {
  if (!stored) return incoming;
  if (!incoming) return stored;
  if (key.startsWith('recipe-') && incoming.updatedAt === stored.updatedAt &&
    incoming.value?.deleted && !stored.value?.deleted) return incoming;
  const [older, newer] = incoming.updatedAt > stored.updatedAt ? [stored, incoming] : [incoming, stored];
  const value = key === 'settings' ? mergeProfile(older, newer)
    : key.startsWith('chat-') ? mergeChat(older.value, newer.value) : newer.value;
  return same(value, newer.value) ? newer : { value, updatedAt: newer.updatedAt + 1 };
}
