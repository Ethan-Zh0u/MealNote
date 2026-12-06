import { Pool } from 'pg';

export async function openAccounts(connectionString) {
  if (!connectionString) throw new Error('Set DATABASE_URL in .env.');
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS journal_users (
        username TEXT PRIMARY KEY,
        password_hash TEXT NOT NULL
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS journal_records (
        username TEXT NOT NULL,
        id TEXT NOT NULL,
        day TEXT NOT NULL,
        updated_at BIGINT NOT NULL,
        deleted_at BIGINT,
        payload TEXT NOT NULL,
        PRIMARY KEY (username, id)
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS journal_settings (
        username TEXT NOT NULL,
        key TEXT NOT NULL,
        updated_at BIGINT NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (username, key)
      )
    `);
  } catch (error) {
    await pool.end();
    throw error;
  }
  return {
    async add(username, hash) {
      const result = await pool.query(
        'INSERT INTO journal_users (username, password_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [username, hash],
      );
      return result.rowCount === 1;
    },
    async hashFor(username) {
      const { rows } = await pool.query('SELECT password_hash FROM journal_users WHERE username=$1', [username]);
      return rows[0]?.password_hash;
    },
    async sync(username) {
      const recRows = (await pool.query(
        'SELECT id, day, updated_at, deleted_at, payload FROM journal_records WHERE username=$1',
        [username],
      )).rows;
      const setRows = (await pool.query(
        'SELECT key, updated_at, payload FROM journal_settings WHERE username=$1',
        [username],
      )).rows;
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
    },
    async putRecord(username, id, day, updatedAt, serialized) {
      await pool.query(
        `INSERT INTO journal_records (username, id, day, updated_at, deleted_at, payload)
         VALUES ($1, $2, $3, $4, NULL, $5)
         ON CONFLICT (username, id) DO UPDATE SET
           day = EXCLUDED.day,
           updated_at = EXCLUDED.updated_at,
           deleted_at = NULL,
           payload = EXCLUDED.payload
         WHERE EXCLUDED.updated_at >= journal_records.updated_at
           AND EXCLUDED.updated_at >= COALESCE(journal_records.deleted_at, 0)`,
        [username, id, day, updatedAt, serialized],
      );
    },
    async deleteRecord(username, id, deletedAt) {
      await pool.query(
        `INSERT INTO journal_records (username, id, day, updated_at, deleted_at, payload)
         VALUES ($1, $2, '', $3, $4, '{}')
         ON CONFLICT (username, id) DO UPDATE SET
           updated_at = EXCLUDED.updated_at,
           deleted_at = EXCLUDED.deleted_at,
           payload = '{}'
         WHERE EXCLUDED.deleted_at >= journal_records.updated_at`,
        [username, id, deletedAt, deletedAt],
      );
    },
    async putSetting(username, key, updatedAt, serialized) {
      await pool.query(
        `INSERT INTO journal_settings (username, key, updated_at, payload)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (username, key) DO UPDATE SET
           updated_at = EXCLUDED.updated_at,
           payload = EXCLUDED.payload
         WHERE EXCLUDED.updated_at >= journal_settings.updated_at`,
        [username, key, updatedAt, serialized],
      );
    },
    close: () => pool.end(),
  };
}
