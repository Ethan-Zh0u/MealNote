import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkConcurrentMeal } from './fixtures/meal-sync.js';
import 'fake-indexeddb/auto';
import { createJournal } from '../server/app.js';
import { openAccounts } from '../server/store.js';
import { cleanEstimate } from '../server/deepseek.js';
import { deleteRecord, recordsFor, saveRecord } from '../src/local.js';
import { intake, summarize } from '../shared/nutrition.js';

test('device storage keeps records for different accounts separate', async () => {
  const alice = { id: 'meal', account: 'alice', photo: 'synthetic' };
  const bob = { id: 'meal', account: 'bob', photo: 'different' };
  await saveRecord(alice);
  await saveRecord(bob);
  assert.deepEqual(await recordsFor('alice'), [alice]);
  assert.deepEqual(await recordsFor('bob'), [bob]);
  await deleteRecord('alice', 'meal');
  assert.deepEqual(await recordsFor('alice'), []);
  assert.deepEqual(await recordsFor('bob'), [bob]);
});

test('daily totals count confirmed portions and retain unknown nutrition', () => {
  const latte = { kind: 'drink', served: 400, consumed: 200, nutrition: { kcal: 160, sugar: null } };
  const pending = { ...latte, consumed: null };
  assert.equal(intake(latte).kcal, 80);
  assert.equal(intake(latte).fluid, 200);
  assert.equal(intake(latte, 400).kcal, 160);
  assert.equal(latte.consumed, 200);
  const totals = summarize([latte, pending]);
  assert.deepEqual(totals.sugar, { value: null, known: 0, total: 1 });
  assert.deepEqual(totals.fluid, { value: 200, known: 1, total: 1 });
});

test('provider estimates preserve absent and invalid quantities', () => {
  const [item] = cleanEstimate({ items: [{ name: 'Latte', served: 400, nutrition: { kcal: 160, sugar: -1 } }] });
  assert.equal(item.served, 400);
  assert.equal(item.nutrition.kcal, 160);
  assert.equal(item.nutrition.sugar, null);
  assert.equal(item.nutrition.caffeine, null);
});

async function verifySession(t, accounts) {
  const pushed = [];
  const app = createJournal({
    accounts, sessionSecret: 'temporary-development-secret-for-tests',
    invite: 'join-fittwin-test', estimate: async () => [{ name: 'Test meal' }],
    ask: async () => ({ answer: 'Test answer.' }),
    sendPush: async (subscription, payload) => pushed.push({ subscription, payload }),
    reminderDelay: 5,
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const health = await fetch(base.slice(0, -4) + '/health');
  assert.deepEqual(await health.json(), { ok:true });
  const username = `meal_${Date.now()}`;
  const password = 'temp-strong-password';
  const credentials = { username, password, invite: 'join-fittwin-test' };
  const request = (path, { method = 'GET', cookie, body, origin } = {}) =>
    fetch(base + path, { method, headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(origin ? { Origin: origin } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    }, body: body ? JSON.stringify(body) : undefined });

  assert.equal((await request('/auth/session')).status, 401);
  assert.equal((await request('/auth/register', { method: 'POST', body: credentials, origin: 'https://invalid.example' })).status, 403);
  assert.equal((await request('/auth/register', { method: 'POST', body: { ...credentials, invite: 'wrong' } })).status, 403);
  const registered = await request('/auth/register', { method: 'POST', body: credentials });
  assert.equal(registered.status, 200);
  assert.match(registered.headers.get('set-cookie'), /Max-Age=2592000.*HttpOnly.*SameSite=Lax/);
  const original = registered.headers.get('set-cookie').split(';')[0];
  assert.match(await accounts.hashFor(username), /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.equal((await request('/auth/register', { method: 'POST', body: credentials })).status, 409);
  assert.equal((await request('/auth/login', { method: 'POST', body: { ...credentials, password: 'wrong-password' } })).status, 401);

  const logged = await request('/auth/login', { method: 'POST', body: credentials });
  assert.equal(logged.status, 200);
  const cookie = logged.headers.get('set-cookie').split(';')[0];
  const remembered = await (await request('/auth/session', { cookie })).json();
  assert.equal(remembered.username, username);
  assert.ok(remembered.expires > Date.now());
  assert.equal((await request('/auth/session', { cookie: cookie + 'x' })).status, 401);
  assert.deepEqual(await (await request('/config', { cookie })).json(), { ai: true, questions: true, pushKey: '', sync: true });
  const future = Date.now() + 2 * 24 * 60 * 60 * 1000;
  assert.equal((await request('/records/future', { method:'PUT', cookie,
    body:{ record:{ day:'2026-12-06', name:'Future' }, updatedAt:future } })).status, 400);
  assert.equal((await request('/records/future', { method:'DELETE', cookie,
    body:{ deletedAt:future } })).status, 400);
  assert.equal((await request('/settings/future-option', { method:'PUT', cookie,
    body:{ value:true, updatedAt:future } })).status, 400);
  const key = 'chat-day-2026-12-09';
  const updates = await Promise.all(['a','b','c'].map((id,date) => request('/settings/' + key, {
    method:'PUT', cookie, body:{ updatedAt:100, value:{ turns:[{id,date}] } },
  })));
  assert.deepEqual(updates.map(response=>response.status), [200,200,200]);
  assert.equal((await Promise.all(updates.map(r=>r.json()))).filter(r=>r.refresh).length,2);
  const { settings } = await (await request('/sync',{cookie})).json();
  assert.deepEqual(settings[key].value.turns.map(turn=>turn.id), ['a','b','c']);
  const putMeal = (name,updatedAt) => request('/records/lunch', { method:'PUT', cookie,
    body:{ record:{ day:'2026-12-06',name, legacyField:{ keep:true } },updatedAt } });
  assert.equal((await putMeal('Milk',100)).status,200);
  const invalidDelete = await request('/records/lunch', { method:'DELETE', cookie, body:[] });
  assert.equal(invalidDelete.status, 400);
  const nullDelete = await fetch(base + '/records/lunch', {
    method:'DELETE', headers:{Cookie:cookie,'Content-Type':'application/json'}, body:'null',
  });
  assert.equal(nullDelete.status, 400);
  assert.equal((await (await request('/sync',{cookie})).json()).records[0].name, 'Milk');
  const olderDelete=await request('/records/lunch',{method:'DELETE',cookie,body:{deletedAt:90}});
  assert.equal(olderDelete.status,200);
  assert.equal((await olderDelete.json()).refresh,true);
  await putMeal('Late retry',100);
  const firstSync = await (await request('/sync',{cookie})).json();
  assert.equal(firstSync.records[0].name,'Milk');
  assert.deepEqual(firstSync.records[0].legacyField, { keep:true });
  assert.equal((await request('/records/lunch', { method:'DELETE', cookie, body:{deletedAt:200} })).status,204);
  await putMeal('Late retry',200);
  assert.deepEqual((await (await request('/sync',{cookie})).json()).records,[]);
  await checkConcurrentMeal((path,options)=>request(path,{...options,cookie}));
  for (let i = 0; i < 31; i++) {
    const route = i % 2 ? '/ask' : '/estimate';
    const body = i % 2 ? { question: 'Test question', facts: [] } : { kind: 'food', note: 'Test meal' };
    assert.equal((await request(route, { method: 'POST', cookie, body })).status, 200);
  }
  assert.equal((await request('/entries', { method: 'POST', cookie, body: { meal: 'sample' } })).status, 404);

  const reminder = '/reminders/4d4ba8cf-2029-4469-9a2a-0816bad4f15c';
  const subscription = { endpoint: 'https://web.push.apple.com/example',
    keys: { p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) } };
  assert.equal((await request(reminder, { method: 'PUT', cookie, body: { date: '2026-12-06', subscription } })).status, 200);
  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(pushed.length, 1);
  assert.match(pushed[0].payload.url, /^\/\?day=2026-12-06&drink=/);
  assert.deepEqual(Object.keys(pushed[0].payload).sort(), ['body', 'tag', 'title', 'url']);
  const recordPath=reminder.replace('reminders','records');
  for (const deleted of [false,true]) {
    await request(recordPath,{method:deleted?'DELETE':'PUT',cookie,
      body:deleted?{deletedAt:300}:{updatedAt:200,record:{day:'2026-12-06',pending:false,name:'Water'}}});
    await request(reminder, { method:'PUT',cookie,body:{date:'2026-12-06',subscription}});
    await new Promise(resolve=>setTimeout(resolve,35));
    assert.equal(pushed.length,1,'a delayed reminder must not notify after confirmation or deletion');
  }
  const logout = await request('/auth/logout', { method: 'POST', cookie });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/);
  assert.equal((await request('/auth/session', { cookie })).status, 401);
  assert.equal((await request('/auth/session', { cookie: original })).status, 200);
}

test('registration, persistent sign-in, logout and reminder contracts', async t => {
  const hashes = new Map();
  await verifySession(t, {
    async hashFor(user) { return hashes.get(user); },
    async add(user, hash) {
      if (hashes.has(user)) return false;
      hashes.set(user, hash);
      return true;
    },
  });
});

test('account API and concurrent meal edits work with SQLite', async t => {
  const accounts = await openAccounts('', { sqlitePath:':memory:' });
  t.after(() => accounts.close());
  await verifySession(t, accounts);
});

test('account API works with PostgreSQL', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const accounts = await openAccounts(process.env.TEST_DATABASE_URL);
  t.after(() => accounts.close());
  await verifySession(t, accounts);
});

test('SQLite keeps a logged-out session revoked after the server restarts', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'journal-session-'));
  const database = join(directory, 'journal.sqlite');
  const secret = 'persistent-session-secret-for-tests';
  const accounts1 = await openAccounts('', { sqlitePath: database });
  const app1 = createJournal({ accounts: accounts1, sessionSecret: secret });
  const server1 = app1.listen(0, '127.0.0.1');
  await once(server1, 'listening');
  const base1 = `http://127.0.0.1:${server1.address().port}/api`;
  const credentials = { username: `restart_${Date.now()}`, password: 'temp-strong-password' };
  const registered = await fetch(base1 + '/auth/register', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(credentials),
  });
  const cookie = registered.headers.get('set-cookie').split(';')[0];
  await fetch(base1 + '/auth/logout', { method:'POST', headers:{Cookie:cookie} });
  await new Promise(resolve => server1.close(resolve));
  await accounts1.close();

  const accounts2 = await openAccounts('', { sqlitePath: database });
  const app2 = createJournal({ accounts: accounts2, sessionSecret: secret });
  const server2 = app2.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise(resolve => server2.close(resolve));
    await accounts2.close();
  });
  await once(server2, 'listening');
  const base2 = `http://127.0.0.1:${server2.address().port}/api`;
  const session = await fetch(base2 + '/auth/session', { headers:{Cookie:cookie} });
  assert.equal(session.status, 401);
});
