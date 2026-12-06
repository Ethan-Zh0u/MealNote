import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker/index.js';

function createMemoryD1() {
  const users = new Map();
  const revoked = new Map();
  return {
    prepare(sql) {
      assert.match(sql, /\b(?:journal_users|revoked_sessions)\b/);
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
              return { meta: { changes: 0 } };
            },
          };
        },
      };
    },
  };
}

test('Cloudflare Worker authenticates and processes AI calls without an app quota', async t => {
  const env = {
    DB: createMemoryD1(),
    ASSETS: { fetch: async () => new Response('<html>OK</html>', { status: 200 }) },
    SESSION_SECRET: 'a'.repeat(64),
    JOURNAL_INVITE_CODE: 'test-invite-1234',
    DEEPSEEK_API_KEY: 'mock-key',
  };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    calls++;
    const prompt = JSON.parse(request.body).messages[0].content;
    const result = prompt.startsWith('Classify') ? { route: 'unrelated' }
      : { items: [{ name: 'Test tea', served: 150 }] };
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
  });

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
  const config = await worker.fetch(new Request('https://fittwin.example/api/config', { headers: { Cookie: cookie } }), env);
  assert.deepEqual(await config.json(), { ai: true, questions: true, pushKey: '' });
  for (let i = 0; i < 31; i++) {
    const route = i % 2 ? 'ask' : 'estimate';
    const body = i % 2 ? { question: 'Test question', facts: [] } : { kind: 'drink', note: 'Test tea', source: 'text' };
    const result = await worker.fetch(new Request(`https://fittwin.example/api/${route}`, {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }), env);
    assert.equal(result.status, 200);
  }
  assert.equal(calls, 31);

  const out = await worker.fetch(new Request('https://fittwin.example/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } }), env);
  assert.equal(out.status, 204);

  const after = await worker.fetch(new Request('https://fittwin.example/api/auth/session', { headers: { Cookie: cookie } }), env);
  assert.equal(after.status, 401);
});
