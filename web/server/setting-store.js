import { mergeSetting } from '../shared/setting-sync.js';

const limit = 500_000;
const byteLength = value => new TextEncoder().encode(value).byteLength;

// Read only the requested key. The conditional update prevents two concurrent
// requests from replacing each other's merged result, including on D1.
export async function storeSetting(key, incoming, read, write) {
  const raw = JSON.stringify(incoming.value ?? null);
  if (byteLength(raw) > limit) return { status:413 };
  if (key !== 'settings' && !key.startsWith('chat-') && !key.startsWith('recipe-')) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const row = await read();
      const version = Number(row?.updated_at ?? 0);
      if (version >= incoming.updatedAt) {
        return { status:200, updatedAt:version, refresh:version !== incoming.updatedAt || row?.payload !== raw };
      }
      if (await write(incoming.updatedAt, raw, version)) {
        return { status:200, updatedAt:incoming.updatedAt };
      }
    }
    return { status:409 };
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
    if (byteLength(serialized) > limit) return { status:413 };
    if (await write(result.updatedAt, serialized, version)) {
      return { status:200, updatedAt:result.updatedAt, refresh:result !== incoming };
    }
  }
  return { status:409 };
}
