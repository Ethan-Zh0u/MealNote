import { parseSyncedRows } from '../shared/sync-rows.js';

export function createD1SyncStore(db) {
  return {
    async sync(username) {
      const [recRows, setRows] = await Promise.all([
        db.prepare('SELECT id, day, updated_at, deleted_at, payload FROM journal_records WHERE username = ?').bind(username).all(),
        db.prepare('SELECT key, updated_at, payload FROM journal_settings WHERE username = ?').bind(username).all(),
      ]);
      return parseSyncedRows(username, recRows.results ?? [], setRows.results ?? []);
    },
    async record(username, id) {
      return db.prepare('SELECT updated_at, deleted_at, payload FROM journal_records WHERE username = ? AND id = ?')
        .bind(username, id).first();
    },
    async putRecord(username, id, day, updatedAt, serialized, expected = null) {
      const result = await db.prepare(
        `INSERT INTO journal_records (username, id, day, updated_at, deleted_at, payload)
         VALUES (?, ?, ?, ?, NULL, ?)
         ON CONFLICT(username, id) DO UPDATE SET
           day = excluded.day,
           updated_at = excluded.updated_at,
           deleted_at = NULL,
           payload = excluded.payload
         WHERE excluded.updated_at > journal_records.updated_at
           AND journal_records.deleted_at IS NULL
           AND (? IS NULL OR journal_records.updated_at = ?)`,
      ).bind(username, id, day, updatedAt, serialized, expected, expected).run();
      return result.meta.changes > 0;
    },
    async deleteRecord(username, id, deletedAt) {
      const result = await db.prepare(
        `INSERT INTO journal_records (username, id, day, updated_at, deleted_at, payload)
         VALUES (?, ?, '', ?, ?, '{}')
         ON CONFLICT(username, id) DO UPDATE SET
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           payload = '{}'
         WHERE excluded.deleted_at >= journal_records.updated_at`,
      ).bind(username, id, deletedAt, deletedAt).run();
      return result.meta.changes > 0;
    },
    async setting(username, key) {
      return db.prepare('SELECT updated_at, payload FROM journal_settings WHERE username = ? AND key = ?')
        .bind(username, key).first();
    },
    async putSetting(username, key, updatedAt, serialized, expected = null) {
      const result = await db.prepare(
        `INSERT INTO journal_settings (username, key, updated_at, payload)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (username, key) DO UPDATE SET
           updated_at = excluded.updated_at,
           payload = excluded.payload
         WHERE excluded.updated_at >= journal_settings.updated_at
           AND (? IS NULL OR journal_settings.updated_at = ?)`,
      ).bind(username, key, updatedAt, serialized, expected, expected).run();
      return result.meta.changes === 1;
    },
  };
}
