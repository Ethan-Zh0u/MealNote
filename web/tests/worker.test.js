import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker/index.js';
import { checkConcurrentMeal } from './fixtures/meal-sync.js';

function createMemoryD1() {
  const users = new Map();
  const revoked = new Map();
  const records = new Map();
  const settings = new Map();
  return {
    prepare(sql) {
      assert.match(sql, /\b(?:journal_users|revoked_sessions|journal_records|journal_settings)\b/);
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes('FROM journal_records')) return records.get(args[0])?.get(args[1]) ?? null;
              if (sql.includes('FROM journal_settings')) return settings.get(args[0])?.get(args[1]) ?? null;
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
            async all() {
              if (sql.includes('FROM journal_records')) {
                const userRecs = records.get(args[0]) ?? new Map();
                return { results: Array.from(userRecs.values()) };
              }
              if (sql.includes('FROM journal_settings')) {
                const userSets = settings.get(args[0]) ?? new Map();
                return { results: Array.from(userSets.values()) };
              }
              return { results: [] };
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
              if (sql.includes('INSERT INTO journal_records') && sql.includes('NULL, ?')) {
                const [username, id, day, updatedAt, payload, expected] = args;
                if (!records.has(username)) records.set(username, new Map());
                const userRecs = records.get(username);
                const existing = userRecs.get(id);
                if (existing && (updatedAt <= existing.updated_at || updatedAt <= (existing.deleted_at ?? 0) ||
                    (expected != null && expected !== existing.updated_at))) {
                  return { meta: { changes: 0 } };
                }
                userRecs.set(id, { id, day, updated_at: updatedAt, deleted_at: null, payload });
                return { meta: { changes: 1 } };
              }
              if (sql.includes('INSERT INTO journal_records') && sql.includes("payload = '{}'")) {
                const [username, id, updatedAt, deletedAt] = args;
                if (!records.has(username)) records.set(username, new Map());
                const userRecs = records.get(username);
                const existing = userRecs.get(id);
                if (existing && deletedAt < existing.updated_at) return { meta: { changes: 0 } };
                userRecs.set(id, { id, day: '', updated_at: updatedAt, deleted_at: deletedAt, payload: '{}' });
                return { meta: { changes: 1 } };
              }
              if (sql.includes('INSERT INTO journal_settings')) {
                const [username, key, updatedAt, payload, expected] = args;
                if (!settings.has(username)) settings.set(username, new Map());
                const userSets = settings.get(username);
                const existing = userSets.get(key);
                if (existing && (updatedAt < existing.updated_at || (expected != null && existing.updated_at !== expected))) return { meta: { changes: 0 } };
                userSets.set(key, { key, updated_at: updatedAt, payload });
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

  const health = await worker.fetch(new Request('https://fittwin.example/health'), env);
  assert.deepEqual(await health.json(), { ok: true });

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
  assert.deepEqual(await config.json(), { ai: true, questions: true, pushKey: '', sync: true });
  const future = Date.now() + 2 * 24 * 60 * 60 * 1000;
  for (const [path, method, body] of [
    ['records/future', 'PUT', { record:{ day:'2026-12-07', name:'Future' }, updatedAt:future }],
    ['records/future', 'DELETE', { deletedAt:future }],
    ['settings/future-option', 'PUT', { value:true, updatedAt:future }],
  ]) {
    const result = await worker.fetch(new Request(`https://fittwin.example/api/${path}`, {
      method, headers:{Cookie:cookie,'Content-Type':'application/json'}, body:JSON.stringify(body),
    }), env);
    assert.equal(result.status, 400);
  }

  const putRec = await worker.fetch(new Request('https://fittwin.example/api/records/meal-1', {
    method: 'PUT',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ record: { id: 'meal-1', day: '2026-12-07', name: 'Oat latte', created: 1000, legacyField: { keep: true } }, updatedAt: 2000 }),
  }), env);
  assert.equal(putRec.status, 200);

  const invalidDelete = await worker.fetch(new Request('https://fittwin.example/api/records/meal-1', {
    method:'DELETE', headers:{Cookie:cookie,'Content-Type':'application/json'}, body:'[]',
  }), env);
  assert.equal(invalidDelete.status, 400);
  const nullDelete = await worker.fetch(new Request('https://fittwin.example/api/records/meal-1', {
    method:'DELETE', headers:{Cookie:cookie,'Content-Type':'application/json'}, body:'null',
  }), env);
  assert.equal(nullDelete.status, 400);

  const invalidPath = await worker.fetch(new Request('https://fittwin.example/api/records/%E0%A4%A', {
    headers:{Cookie:cookie},
  }), env);
  assert.equal(invalidPath.status, 400);

  const stalePut = await worker.fetch(new Request('https://fittwin.example/api/records/meal-1', {
    method: 'PUT',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ record: { id: 'meal-1', day: '2026-12-07', name: 'Old name', created: 1000 }, updatedAt: 1500 }),
  }), env);
  assert.equal(stalePut.status, 200);
  const rejected = await worker.fetch(new Request('https://fittwin.example/api/records/meal-1', {
    method:'DELETE', headers:{Cookie:cookie,'Content-Type':'application/json'},
    body:JSON.stringify({deletedAt:1800}),
  }),env);
  assert.equal(rejected.status,200);
  assert.equal((await rejected.json()).refresh,true);

  const putSet = await worker.fetch(new Request('https://fittwin.example/api/settings/settings', {
    method: 'PUT',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: { tags: [{ name: 'Latte', served: 350 }] }, updatedAt: 2100 }),
  }), env);
  assert.equal(putSet.status, 200);

  const synced1 = await (await worker.fetch(new Request('https://fittwin.example/api/sync', { headers: { Cookie: cookie } }), env)).json();
  assert.equal(synced1.records.length, 1);
  assert.equal(synced1.records[0].name, 'Oat latte');
  assert.deepEqual(synced1.records[0].legacyField, { keep: true });
  assert.equal(synced1.records[0].account, 'alice');
  assert.deepEqual(synced1.settings.settings.value, { tags: [{ name: 'Latte', served: 350 }] });
  const key='chat-day-2026-12-07';
  const chatWrites = await Promise.all(['phone','laptop'].map((id,date) =>
    worker.fetch(new Request('https://fittwin.example/api/settings/'+key, {
      method:'PUT', headers:{ Cookie:cookie, 'Content-Type':'application/json' },
      body:JSON.stringify({value:{turns:[{id,date}]},updatedAt:2150}),
    }),env)));
  assert.deepEqual(chatWrites.map(response=>response.status),[200,200]);
  const {settings} = await (await worker.fetch(new Request('https://fittwin.example/api/sync',{headers:{Cookie:cookie}}),env)).json();
  assert.deepEqual(settings[key].value.turns.map(turn=>turn.id),['phone','laptop']);

  const delRec = await worker.fetch(new Request('https://fittwin.example/api/records/meal-1', {
    method: 'DELETE',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ deletedAt: 2500 }),
  }), env);
  assert.equal(delRec.status, 204);
  await worker.fetch(new Request('https://fittwin.example/api/records/meal-1', {
    method:'PUT', headers:{ Cookie:cookie, 'Content-Type':'application/json' },
    body:JSON.stringify({record:{day:'2026-12-07',name:'Late retry'},updatedAt:2500}),
  }),env);

  const synced2 = await (await worker.fetch(new Request('https://fittwin.example/api/sync', { headers: { Cookie: cookie } }), env)).json();
  assert.equal(synced2.records.length, 0);
  assert.deepEqual(synced2.deleted, [{ id: 'meal-1', deletedAt: 2500 }]);
  await checkConcurrentMeal((path,{method,body}={})=>worker.fetch(new Request('https://fittwin.example/api'+path,{
    method,headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(body),
  }),env));
  for (let i = 0; i < 31; i++) {
    const route = i % 2 ? 'ask' : 'estimate';
    const body = i % 2 ? { question: 'Test question', facts: [] } : { kind: 'drink', note: 'Test tea', source: 'text' };
    const result = await worker.fetch(new Request(`https://fittwin.example/api/${route}`, {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }), env);
    assert.equal(result.status, 200);
  }
  assert.equal(calls, 31);

  const badJson = await worker.fetch(new Request('https://fittwin.example/api/records/bad-json', {
    method:'DELETE', headers:{Cookie:cookie, 'Content-Type':'application/json'}, body:'{',
  }), env);
  assert.equal(badJson.status, 400);
  const oversized = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(8 * 1024 * 1024 + 1));
      controller.close();
    },
  });
  const tooLarge = await worker.fetch(new Request('https://fittwin.example/api/records/large', {
    method:'PUT', headers:{Cookie:cookie, 'Content-Type':'application/json'}, body:oversized, duplex:'half',
  }), env);
  assert.equal(tooLarge.status, 413);

  const out = await worker.fetch(new Request('https://fittwin.example/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } }), env);
  assert.equal(out.status, 204);

  const after = await worker.fetch(new Request('https://fittwin.example/api/auth/session', { headers: { Cookie: cookie } }), env);
  assert.equal(after.status, 401);
});
