import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker/index.js';

function createMemoryD1() {
  const users = new Map();
  const revoked = new Map();
  const usage = new Map();
  return {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes('FROM journal_users')) {
                const hash = users.get(args[0]);
                return hash ? { password_hash: hash } : null;
              }
              if (sql.includes('FROM revoked_sessions')) {
                const exp = revoked.get(args[0]);
                return exp && exp > args[1] ? { 1: 1 } : null;
              }
              if (sql.includes('FROM ai_usage')) {
                return usage.has(args[0]) ? { count: usage.get(args[0]) } : null;
              }
              return null;
            },
            async run() {
              if (sql.includes('INSERT OR IGNORE INTO journal_users')) {
                if (users.has(args[0])) return { meta: { changes: 0 } };
                users.set(args[0], args[1]);
                return { meta: { changes: 1 } };
              }
              if (sql.includes('INSERT OR REPLACE INTO revoked_sessions')) {
                revoked.set(args[0], args[1]);
                return { meta: { changes: 1 } };
              }
              if (sql.includes('DELETE FROM revoked_sessions')) return { meta: { changes: 0 } };
              if (sql.includes('INSERT OR IGNORE INTO ai_usage')) {
                if (!usage.has(args[0])) usage.set(args[0], 0);
                return { meta: { changes: 1 } };
              }
              if (sql.includes('UPDATE ai_usage')) {
                const current = usage.get(args[0]) ?? 0;
                if (current >= args[1]) return { meta: { changes: 0 } };
                usage.set(args[0], current + 1);
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            },
          };
        },
      };
    },
  };
}

test('Cloudflare Worker serves assets, auth, and D1 session revocation', async () => {
  const env = {
    DB: createMemoryD1(),
    ASSETS: { fetch: async () => new Response('<html>OK</html>', { status: 200 }) },
    SESSION_SECRET: 'a'.repeat(64),
    JOURNAL_INVITE_CODE: 'test-invite-1234',
    AI_DAILY_LIMIT: '30',
  };

  const home = await worker.fetch(new Request('https://fittwin.example/'), env);
  assert.equal(home.status, 200);
  assert.equal(await home.text(), '<html>OK</html>');

  const cfg = await worker.fetch(new Request('https://fittwin.example/api/auth/config'), env);
  assert.deepEqual(await cfg.json(), { inviteRequired: true });

  const badInvite = await worker.fetch(new Request('https://fittwin.example/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'password123', invite: 'wrong' }),
  }), env);
  assert.equal(badInvite.status, 403);

  const reg = await worker.fetch(new Request('https://fittwin.example/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'password123', invite: 'test-invite-1234' }),
  }), env);
  assert.equal(reg.status, 200);
  const cookie = reg.headers.get('set-cookie').split(';')[0];

  const sess = await worker.fetch(new Request('https://fittwin.example/api/auth/session', { headers: { Cookie: cookie } }), env);
  assert.equal(sess.status, 200);
  assert.equal((await sess.json()).username, 'alice');

  const out = await worker.fetch(new Request('https://fittwin.example/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } }), env);
  assert.equal(out.status, 204);

  const after = await worker.fetch(new Request('https://fittwin.example/api/auth/session', { headers: { Cookie: cookie } }), env);
  assert.equal(after.status, 401);
});
