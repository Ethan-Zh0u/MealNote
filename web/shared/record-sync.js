// A line is one unit of change: portions, units and the nutrition basis must
// travel together. IDs are stable within a meal. An absent line with a version
// is a removal, not a field missing from an old client.
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const byId = row => new Map(row.items.map(item => [item.id,item]));
const time = row => Number(row?.updatedAt ?? row?.created ?? 0);
const headers = {
  date:['day','created','period'], note:['note'], pictures:['photos','photo'],
  pending:['pending','remindAt'], title:['name'],
};

function stableItems(row) {
  return Array.isArray(row?.items) && row.items.length &&
    row.items.every(i => typeof i?.id === 'string' && i.id && typeof i.name === 'string') &&
    byId(row).size === row.items.length;
}

function autoTitle(row) {
  return ['、',', '].find(sep => row.items.map(i=>i.name).join(sep).slice(0,100) === row.name);
}

function versions(row) {
  const meta = row?.itemSync;
  if (!meta?.root || meta.revision !== row.revision || !meta.lines || !meta.fields || !stableItems(row)) return null;
  const valid = t => Number.isSafeInteger(t) && t > 0 && t <= time(row);
  if (!Object.values(meta.lines).every(v => v?.id && valid(v.at)) ||
      !row.items.every(i => Object.hasOwn(meta.lines,i.id)) ||
      !Object.keys(headers).every(key => valid(meta.fields[key]))) return null;
  return meta;
}

// An alternative belongs to one line of one exact revision. Never treat
// metadata from a previous edit as a new item or a cross-entry operation.
export function alternativeFor(row, item) {
  const other = versions(row)?.lines[item.id]?.alternative;
  return other && other.id === item.id && typeof other.name === 'string' &&
    ['water','drink','food','supplement'].includes(other.kind) ? other : null;
}

export function stampMeal(previous, row) {
  const { itemSync: ignored, ...next } = row;
  if (!stableItems(next) || !next.revision) return next;
  const prior = versions(previous);
  const from = stableItems(previous) ? previous : next;
  const root = prior?.root ?? from.revision ?? ('created-' + time(from));
  const before = byId(from), after = byId(next);
  const original = { at:time(from) || time(next), id:root };
  const lines = new Map(Object.entries(prior?.lines ?? {}));
  for (const id of new Set([...before.keys(),...after.keys()])) {
    const old = lines.get(id) ?? original;
    lines.set(id,same(before.get(id),after.get(id)) ? old :
      { at:time(next), id:next.revision, parent:old.id });
  }
  const fields = {};
  for (const [key,group] of Object.entries(headers)) {
    const derived = key === 'title' && autoTitle(from) && autoTitle(next);
    const changed = !derived && group.some(k=>!same(from[k],next[k]));
    fields[key] = changed ? time(next) : prior?.fields[key] ?? original.at;
  }
  const pictureId = fields.pictures === time(next) && from !== next ? next.revision : prior?.pictureId ?? root;
  return { ...next, itemSync:{root,revision:next.revision,lines:Object.fromEntries(lines),fields,pictureId} };
}

// Keep both chat turns and the existing portion history. Do not replace
// a newer copy of a turn (for example, a change to its saved flag).
function union(first, second, dateField) {
  const entries = new Map();
  for (const value of [...first,...second]) {
    if (value && typeof value === 'object') entries.set(value.id ?? JSON.stringify(value),value);
  }
  return [...entries.values()].sort((a,b)=>(a[dateField] ?? 0)-(b[dateField] ?? 0));
}

// The stored version wins exact ties. Return an input unchanged when it
// already includes the other side, so retries do not mint revisions forever.
export function mergeMeal(incoming, stored) {
  const [older, newer] = time(incoming) > time(stored) ? [stored,incoming] : [incoming,stored];
  const a = versions(older), b = versions(newer);
  // Different roots for one clarification are independent confirmations.
  // Only edits descended from the accepted entry may supersede it.
  if (a && b && a.root !== b.root && incoming.id === stored.id && /^ask-[a-f0-9-]{36}$/i.test(stored.id)) return stored;
  if (!a || !b || a.root !== b.root || older.id !== newer.id) return newer;
  const first = byId(older), items = byId(newer);
  const lines = new Map(Object.entries(b.lines));
  let combined = false;
  for (const [id,v] of Object.entries(a.lines)) {
    const w = lines.get(id);
    const earlier = first.get(id), latest = items.get(id);
    if (v.id === w?.id) {
      // Another device may still have this exact line from before the
      // conflict was detected. Its unrelated edit must keep the snapshot.
      if (v.alternative && !w.alternative) {
        lines.set(id,v);
        combined = true;
      }
      continue;
    }
    // Removing a line wins against a stale edit of that same ID.
    // Break matching line times with a previously accepted decision, then
    // the stored line. The timestamp of an unrelated edit is irrelevant.
    const tied = v.at === w?.at && (Boolean(v.alternative) !== Boolean(w.alternative)
      ? Boolean(v.alternative) : older === stored);
    const useFirst = !w || (!earlier && latest) || (!!earlier === !!latest && (v.at > w.at || tied));
    const winner = useFirst ? v : w;
    const alternative = useFirst ? latest : earlier;
    if (useFirst) {
      combined = true;
      if (earlier) items.set(id,earlier);
      else items.delete(id);
      lines.set(id,v);
    }
    // Two edits of the same version are a conflict. Retain one recoverable
    // snapshot outside of items; a later deliberate edit clears it.
    if (earlier && latest && v.parent && w?.parent === v.parent &&
        !same(earlier,latest) && !winner.alternative) {
      combined = true;
      lines.set(id,{ ...winner, alternative });
    }
  }
  if (!items.size) return newer;
  const result = { ...newer };
  const fields = { ...b.fields };
  for (const [key, group] of Object.entries(headers)) {
    if (a.fields[key] <= b.fields[key]) continue;
    combined = true;
    fields[key] = a.fields[key];
    for (const k of group) {
      if (Object.hasOwn(older,k)) result[k] = older[k];
      else delete result[k];
    }
  }
  for (const [key, date] of [['portionHistory','when'],['conversation','date']]) {
    if (!Array.isArray(older[key]) || !older[key].length) continue;
    const recent = Array.isArray(newer[key]) ? newer[key] : [];
    const values = union(older[key],recent,date);
    if (values.length > recent.length) {
      result[key] = values;
      combined = true;
    }
  }
  if (!combined) return newer;
  const titleSource = a.fields.title > b.fields.title ? older : newer;
  const separator = autoTitle(titleSource);
  result.items = [...items.values()];
  result.kind = result.items.length === 1 ? result.items[0].kind : 'both';
  if (separator) result.name = result.items.map(item=>item.name).join(separator).slice(0,100);
  result.updatedAt = time(newer) + 1;
  result.revision = crypto.randomUUID();
  const pictureId = a.fields.pictures > b.fields.pictures ? a.pictureId : b.pictureId;
  result.itemSync = {root:b.root,revision:result.revision,lines:Object.fromEntries(lines),fields,pictureId};
  return result;
}
