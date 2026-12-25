export function parseSyncedRows(username, recRows = [], setRows = []) {
  const records = [];
  const deleted = [];
  for (const row of recRows) {
    if (row.deleted_at) {
      deleted.push({ id: row.id, deletedAt: Number(row.deleted_at) });
      continue;
    }
    try {
      const parsed = JSON.parse(row.payload);
      if (parsed && typeof parsed === 'object') {
        records.push({ ...parsed, id: row.id, day: row.day || parsed.day, account: username, updatedAt: Number(row.updated_at) });
      }
    } catch { /* Ignore malformed payload. */ }
  }
  const settings = {};
  for (const row of setRows) {
    try {
      settings[row.key] = { value: JSON.parse(row.payload), updatedAt: Number(row.updated_at) };
    } catch { /* Ignore malformed payload. */ }
  }
  return { records, deleted, settings };
}
