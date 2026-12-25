import { mergeMeal } from '../shared/record-sync.js';

const limit = 1_200_000;
const byteLength = value => new TextEncoder().encode(value).byteLength;

// Another client can commit after a device downloaded /sync. Merge against
// the actual row and compare its timestamp in the same SQL statement as the
// write. A conflict restarts from the new row, never from the old merge.
export async function storeRecord(incoming, read, write) {
  const raw = JSON.stringify(incoming);
  if (byteLength(raw) > limit) return { status:413 };
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await read();
    const version = Number(row?.updated_at ?? 0);
    if (row?.deleted_at) return { status:200, updatedAt:version, refresh:true };
    let current;
    if (row) {
      try {
        current = { ...JSON.parse(row.payload), id:incoming.id, account:incoming.account, updatedAt:version };
      } catch { /* A new valid upload can replace malformed legacy data. */ }
    }
    const meal = current ? mergeMeal(incoming,current) : incoming;
    if (meal === current || meal.updatedAt <= version) {
      return { status:200, updatedAt:version,
        refresh:version !== incoming.updatedAt || current?.revision !== incoming.revision };
    }
    const serialized = meal === incoming ? raw : JSON.stringify(meal);
    if (byteLength(serialized) > limit) return { status:413 };
    if (await write(meal.day, meal.updatedAt, serialized, version)) {
      return { status:200, updatedAt:meal.updatedAt, refresh:meal !== incoming };
    }
  }
  return { status:409 };
}
