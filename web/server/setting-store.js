import { mergeSetting } from '../shared/setting-sync.js';

const limit = 500_000;

// Read only the requested key. The conditional update prevents two concurrent
// requests from replacing each other's merged result, including on D1.
export async function storeSetting(key, incoming, read, write) {
  const raw = JSON.stringify(incoming.value ?? null);
  if (raw.length > limit) return { status:413 };
  if (key !== 'settings' && !key.startsWith('chat-') && !key.startsWith('recipe-')) {
    await write(incoming.updatedAt, raw, null);
    return { status:200, updatedAt:incoming.updatedAt };
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await read();
    const version = Number(row?.updated_at ?? 0);
    let current;
    if (row) {
      try { current = { updatedAt:version, value:JSON.parse(row.payload) }; }
      catch { /* Replace an unreadable legacy value. */ }
    }
    const result = mergeSetting(key, incoming, current);
    if (result === current) return { status:200, updatedAt:version,
      refresh:version !== incoming.updatedAt || row.payload !== raw };
    const serialized = JSON.stringify(result.value ?? null);
    if (serialized.length > limit) return { status:413 };
    if (await write(result.updatedAt, serialized, version)) {
      return { status:200, updatedAt:result.updatedAt, refresh:result !== incoming };
    }
  }
  return { status:409 };
}
