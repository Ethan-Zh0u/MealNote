import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { parseSyncedRows } from '../shared/sync-rows.js';

const defaultSqlitePath = fileURLToPath(new URL('../data/journal.sqlite', import.meta.url));

export function openSqliteAccounts(dbPath = defaultSqlitePath) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS journal_users (
      username TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS journal_records (
      username TEXT NOT NULL,
      id TEXT NOT NULL,
      day TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
      payload TEXT NOT NULL,
      PRIMARY KEY (username, id)
    );
    CREATE TABLE IF NOT EXISTS journal_settings (
      username TEXT NOT NULL,
      key TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY (username, key)
    );
    CREATE TABLE IF NOT EXISTS revoked_sessions (
      signature TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_journal_records_user_day
      ON journal_records (username, day);
  `);
  const insertUser = db.prepare('INSERT OR IGNORE INTO journal_users (username, password_hash) VALUES (?, ?)');
  const selectHash = db.prepare('SELECT password_hash FROM journal_users WHERE username = ?');
  const selectRecs = db.prepare('SELECT id, day, updated_at, deleted_at, payload FROM journal_records WHERE username = ?');
  const selectRec = db.prepare('SELECT updated_at, deleted_at, payload FROM journal_records WHERE username = ? AND id = ?');
  const selectSets = db.prepare('SELECT key, updated_at, payload FROM journal_settings WHERE username = ?');
  const selectSet = db.prepare('SELECT updated_at, payload FROM journal_settings WHERE username = ? AND key = ?');
  const selectRevoked = db.prepare('SELECT 1 FROM revoked_sessions WHERE signature = ? AND expires_at > ?');
  const insertRevoked = db.prepare('INSERT OR REPLACE INTO revoked_sessions (signature, expires_at) VALUES (?, ?)');
  const deleteRevoked = db.prepare('DELETE FROM revoked_sessions WHERE expires_at <= ?');
  const upsertRec = db.prepare(`
    INSERT INTO journal_records (username, id, day, updated_at, deleted_at, payload)
    VALUES (?, ?, ?, ?, NULL, ?)
    ON CONFLICT (username, id) DO UPDATE SET
      day = excluded.day,
      updated_at = excluded.updated_at,
      deleted_at = NULL,
      payload = excluded.payload
    WHERE excluded.updated_at > journal_records.updated_at
      AND journal_records.deleted_at IS NULL
      AND (? IS NULL OR journal_records.updated_at = ?)
  `);
  const markDeleted = db.prepare(`
    INSERT INTO journal_records (username, id, day, updated_at, deleted_at, payload)
    VALUES (?, ?, '', ?, ?, '{}')
    ON CONFLICT (username, id) DO UPDATE SET
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at,
      payload = '{}'
    WHERE excluded.deleted_at >= journal_records.updated_at
  `);
  const upsertSet = db.prepare(`
    INSERT INTO journal_settings (username, key, updated_at, payload)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (username, key) DO UPDATE SET
      updated_at = excluded.updated_at,
      payload = excluded.payload
    WHERE excluded.updated_at >= journal_settings.updated_at
      AND (? IS NULL OR journal_settings.updated_at = ?)
  `);
  return {
    async add(username, hash) {
      return insertUser.run(username, hash).changes === 1;
    },
    async hashFor(username) {
      return selectHash.get(username)?.password_hash;
    },
    async isSessionRevoked(signature, now) {
      return Boolean(selectRevoked.get(signature, now));
    },
    async revokeSession(signature, expiresAt) {
      insertRevoked.run(signature, expiresAt);
    },
    async sweepRevokedSessions(now) {
      deleteRevoked.run(now);
    },
    async sync(username) {
      return parseSyncedRows(username, selectRecs.all(username), selectSets.all(username));
    },
    async record(username, id) {
      return selectRec.get(username, id);
    },
    async putRecord(username, id, day, updatedAt, serialized, expected = null) {
      return upsertRec.run(username, id, day, updatedAt, serialized, expected, expected).changes > 0;
    },
    async deleteRecord(username, id, deletedAt) {
      return markDeleted.run(username, id, deletedAt, deletedAt).changes > 0;
    },
    async setting(username, key) {
      return selectSet.get(username, key);
    },
    async putSetting(username, key, updatedAt, serialized, expected = null) {
      return upsertSet.run(username, key, updatedAt, serialized, expected, expected).changes === 1;
    },
    close: async () => { db.close(); },
  };
}

export async function openAccounts(connectionString, { sqlitePath } = {}) {
  if (!connectionString) return openSqliteAccounts(sqlitePath);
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
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_journal_records_user_day
        ON journal_records (username, day)
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS revoked_sessions (
        signature TEXT PRIMARY KEY,
        expires_at BIGINT NOT NULL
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
    async isSessionRevoked(signature, now) {
      const result = await pool.query('SELECT 1 FROM revoked_sessions WHERE signature=$1 AND expires_at>$2', [signature, now]);
      return result.rowCount > 0;
    },
    async revokeSession(signature, expiresAt) {
      await pool.query(
        'INSERT INTO revoked_sessions (signature, expires_at) VALUES ($1, $2) ON CONFLICT (signature) DO UPDATE SET expires_at=EXCLUDED.expires_at',
        [signature, expiresAt],
      );
    },
    async sweepRevokedSessions(now) {
      await pool.query('DELETE FROM revoked_sessions WHERE expires_at <= $1', [now]);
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
      return parseSyncedRows(username, recRows, setRows);
    },
    async record(username, id) {
      const result = await pool.query('SELECT updated_at, deleted_at, payload FROM journal_records WHERE username=$1 AND id=$2', [username,id]);
      return result.rows[0];
    },
    async putRecord(username, id, day, updatedAt, serialized, expected = null) {
      const result = await pool.query(
        `INSERT INTO journal_records (username, id, day, updated_at, deleted_at, payload)
         VALUES ($1, $2, $3, $4, NULL, $5)
         ON CONFLICT (username, id) DO UPDATE SET
           day = EXCLUDED.day,
           updated_at = EXCLUDED.updated_at,
           deleted_at = NULL,
           payload = EXCLUDED.payload
         WHERE EXCLUDED.updated_at > journal_records.updated_at
           AND journal_records.deleted_at IS NULL
           AND ($6::bigint IS NULL OR journal_records.updated_at = $6)`,
        [username, id, day, updatedAt, serialized, expected],
      );
      return result.rowCount > 0;
    },
    async deleteRecord(username, id, deletedAt) {
      const result = await pool.query(
        `INSERT INTO journal_records (username, id, day, updated_at, deleted_at, payload)
         VALUES ($1, $2, '', $3, $4, '{}')
         ON CONFLICT (username, id) DO UPDATE SET
           updated_at = EXCLUDED.updated_at,
           deleted_at = EXCLUDED.deleted_at,
           payload = '{}'
         WHERE EXCLUDED.deleted_at >= journal_records.updated_at`,
        [username, id, deletedAt, deletedAt],
      );
      return result.rowCount > 0;
    },
    async setting(username, key) {
      const result = await pool.query('SELECT updated_at, payload FROM journal_settings WHERE username = $1 AND key = $2', [username, key]);
      return result.rows[0];
    },
    async putSetting(username, key, updatedAt, serialized, expected = null) {
      const result = await pool.query(
        `INSERT INTO journal_settings (username, key, updated_at, payload)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (username, key) DO UPDATE SET
           updated_at = EXCLUDED.updated_at,
           payload = EXCLUDED.payload
         WHERE EXCLUDED.updated_at >= journal_settings.updated_at
           AND ($5::bigint IS NULL OR journal_settings.updated_at = $5)`,
        [username, key, updatedAt, serialized, expected],
      );
      return result.rowCount === 1;
    },
    close: () => pool.end(),
  };
}
