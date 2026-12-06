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
    close: () => pool.end(),
  };
}
