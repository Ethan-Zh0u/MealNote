import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { draftsFor, editJournal, getLocal, recordsFor, replaceDraft, saveRecord, setLocal } from '../src/local.js';
import { commitEntry, deleteEntry, DELETED_META_KEY, mergeSyncState, saveLocalSetting, syncAccount, writeEntry } from '../src/sync.js';

test('an old offline deletion survives a failed upload and retries until the server acknowledges it',async()=>{
  const account=crypto.randomUUID();
  const deletedAt=Date.now()-100*24*60*60*1000;
  const row={id:'outdated',day:'2026-01-10',name:'Milk',updatedAt:deletedAt-1};
  await setLocal(account,DELETED_META_KEY,{[row.id]:deletedAt});
  let attempts=0,accepted=false;
  const apiFetch=async (path,request)=>{
    if (path==='/sync') return accepted ? {deleted:[{id:row.id,deletedAt}]} : {records:[row]};
    assert.equal(request.method,'DELETE');
    assert.equal(request.body.deletedAt,deletedAt);
    if (!attempts++) throw new Error('disconnected');
    accepted=true;
    return {};
  };
  await assert.rejects(syncAccount(account,{apiFetch}),/disconnected/);
  assert.deepEqual(await getLocal(account,DELETED_META_KEY),{[row.id]:deletedAt});
  await syncAccount(account,{apiFetch});
  assert.equal(attempts,2);
  assert.deepEqual(await recordsFor(account),[]);
  await syncAccount(account,{apiFetch});
  assert.equal(await getLocal(account,DELETED_META_KEY),undefined);
  assert.equal(attempts,2);
});

test('an edit accepted after sync started retires a rejected delete without waiting for another sync',async()=>{
  const account=crypto.randomUUID(),id='drink';
  const row=await writeEntry(account,{id,day:'2026-12-10',name:'Water',revision:'a'});
  const stamp=await deleteEntry(account,row);
  const newer={...row,revision:'b',updatedAt:stamp+10};
  let reads=0,writes=0;
  const result=await syncAccount(account,{apiFetch:async(path,request)=>{
    if(path==='/sync') return {records:[reads++?newer:row]};
    if (request.method!=='DELETE') assert.fail('unexpected write');
    writes++;
    return {ok:true,refresh:true};
  }});
  assert.equal(reads,2);
  assert.equal(writes,1);
  assert.equal(result.records[0]?.revision,'b');
  assert.equal(await getLocal(account,DELETED_META_KEY),undefined);
});

test('a failed paired write keeps both the original drink and its draft, then a retry commits exactly once', async () => {
  const account = crypto.randomUUID();
  const expected = await writeEntry(account, { id: 'cup', pending: true, revision: 'a' });
  const draft = { id: 'draft-cup', data: { name: 'coffee' } };
  await editJournal(account, journal => replaceDraft(journal, draft.id, draft));
  const next = { ...expected, pending: false, revision: 'b' };
  const params = { expected, draftId: draft.id };
  await assert.rejects(commitEntry(account, next, { ...params, profile: () => { throw Error('storage error'); }}), /storage error/);
  assert.deepEqual(await recordsFor(account), [expected]);
  assert.deepEqual(await draftsFor(account), [draft]);
  assert.equal(await getLocal(account, 'settings'), undefined);
  const profile = () => ({ tags:[{ id:'coffee' }] });
  const saved = await commitEntry(account, next, { ...params, profile });
  assert.equal(saved.entry.pending, false);
  assert.deepEqual(saved.setting.value.tags, profile().tags);
  assert.deepEqual(await draftsFor(account), []);
  assert.equal(await commitEntry(account, next, { ...params, profile: () => assert.fail('no stale shortcut') }), null);
  assert.deepEqual(await recordsFor(account), [saved.entry]);
  assert.deepEqual((await getLocal(account, 'settings')).tags, profile().tags);
});

test('storage breaks ties for simultaneous edits and a deletion wins over an equal-time edit', () => {
  const local = { id:'same',revision:'local',account:'qa',updatedAt:24,name:'local edit' };
  const saved = { ...local,revision:'first',name:'accepted edit' };
  const merged = mergeSyncState({account:'qa',localRecords:[local],remote:{records:[saved]}});
  assert.deepEqual(merged.recordsToSave,[saved]);
  assert.deepEqual(merged.recordsToUpload,[]);
  const deleted = mergeSyncState({account:'qa',localRecords:[local],remote:{deleted:[{id:'same',deletedAt:24}]}});
  assert.deepEqual(deleted.recordIdsToDelete,['same']);
  assert.deepEqual(deleted.recordsToUpload,[]);
});

test('mergeSyncState resolves newer records, deletions, and settings across devices', () => {
  const plan = mergeSyncState({
    account: 'alice',
    now: 5000,
    localRecords: [
      { id: 'only-local', day: '2026-12-07', name: 'Local tea', created: 1000, updatedAt: 1000 },
      { id: 'conflict-local-wins', day: '2026-12-07', name: 'Updated local', created: 1000, updatedAt: 3000 },
      { id: 'conflict-remote-wins', day: '2026-12-07', name: 'Old local', created: 1000, updatedAt: 1000 },
      { id: 'deleted-remotely', day: '2026-12-07', name: 'Should remove', created: 1000, updatedAt: 1000 },
    ],
    localDeleted: { 'deleted-locally': 4000 },
    localSettings: { tags: [{ name: 'Old', served: 250 }] },
    localSettingsMeta: { settings: 1000 },
    remote: {
      records: [
        { id: 'only-remote', day: '2026-12-07', name: 'Remote meal', created: 2000, updatedAt: 2000 },
        { id: 'conflict-local-wins', day: '2026-12-07', name: 'Stale remote', created: 1000, updatedAt: 2000 },
        { id: 'conflict-remote-wins', day: '2026-12-07', name: 'New remote', created: 1000, updatedAt: 3500 },
        { id: 'deleted-locally', day: '2026-12-07', name: 'Delete me', created: 1000, updatedAt: 2000 },
      ],
      deleted: [{ id: 'deleted-remotely', deletedAt: 2500 }],
      settings: {
        settings: { value: { tags: [{ name: 'New', served: 350 }] }, updatedAt: 3200 },
      },
    },
  });

  assert.deepEqual(plan.recordIdsToDelete, ['deleted-remotely']);
  assert.deepEqual(plan.deletesToUpload, [{ id: 'deleted-locally', deletedAt: 4000 }]);
  assert.deepEqual(plan.recordsToUpload.map(r => r.id).sort(), ['conflict-local-wins', 'only-local']);
  assert.deepEqual(plan.recordsToSave.map(r => r.id).sort(), ['conflict-remote-wins', 'only-remote']);
  assert.deepEqual(plan.mergedSettings, { tags: [{ name: 'New', served: 350 }] });
  const mergedNames = Object.fromEntries(plan.mergedRecords.map(r => [r.id, r.name]));
  assert.deepEqual(mergedNames, {
    'only-local': 'Local tea',
    'only-remote': 'Remote meal',
    'conflict-local-wins': 'Updated local',
    'conflict-remote-wins': 'New remote',
  });
});

test('syncAccount downloads remote records into fresh IndexedDB and uploads local records', async () => {
  const account = `sync_user_${Date.now()}`;
  await saveRecord({ id: 'local-1', account, day: '2026-12-07', name: 'Local bowl', created: 1200, updatedAt: 1200 });
  await setLocal(account, DELETED_META_KEY, { 'gone-1': 3000 });

  const calls = [];
  const apiFetch = async (path, options = {}) => {
    calls.push({ path, method: options.method ?? 'GET', body: options.body });
    if (path === '/sync') {
      return {
        records: [
          { id: 'remote-1', day: '2026-12-07', name: 'Cloud coffee', created: 2000, updatedAt: 2000 },
          { id: 'gone-1', day: '2026-12-07', name: 'Deleted on phone', created: 1000, updatedAt: 1500 },
        ],
        deleted: [],
        settings: {
          settings: { value: { tags: [{ name: 'Americano', served: 350 }] }, updatedAt: 2500 },
        },
      };
    }
    return { ok: true };
  };

  const result = await syncAccount(account, { apiFetch });
  assert.equal(result.records.length, 2);
  assert.deepEqual(result.settings, { tags: [{ name: 'Americano', served: 350 }] });

  const saved = await recordsFor(account);
  assert.deepEqual(saved.map(r => r.id).sort(), ['local-1', 'remote-1']);
  assert.deepEqual(await getLocal(account, 'settings'), { tags: [{ name: 'Americano', served: 350 }] });
  assert.ok(calls.some(c => c.method === 'PUT' && c.path === '/records/local-1'));
  assert.ok(calls.some(c => c.method === 'DELETE' && c.path === '/records/gone-1'));
});

test('local SQLite account store works without PostgreSQL for accounts, records, and settings', async () => {
  const { openAccounts } = await import('../server/store.js');
  const store = await openAccounts('', { sqlitePath: ':memory:' });
  try {
    assert.equal(await store.add('alice', 'salt:hash'), true);
    assert.equal(await store.add('alice', 'salt:other'), false);
    assert.equal(await store.hashFor('alice'), 'salt:hash');

    await store.putRecord('alice', 'rec-1', '2026-12-07', 2000, JSON.stringify({ name: 'Latte', created: 2000 }));
    await store.putSetting('alice', 'settings', 2100, JSON.stringify({ waterGoal: 2000 }));
    const synced = await store.sync('alice');
    assert.equal(synced.records.length, 1);
    assert.equal(synced.records[0].name, 'Latte');
    assert.deepEqual(synced.settings.settings, { value: { waterGoal: 2000 }, updatedAt: 2100 });

    await store.deleteRecord('alice', 'rec-1', 3000);
    await store.putRecord('alice','rec-1','2026-12-07',3000,JSON.stringify({name:'Old coffee'}));
    const afterDelete = await store.sync('alice');
    assert.equal(afterDelete.records.length, 0);
    assert.deepEqual(afterDelete.deleted, [{ id: 'rec-1', deletedAt: 3000 }]);
  } finally {
    await store.close();
  }
});

test('a late sync response cannot replace edits made while waiting for the network', async()=>{
  const account=crypto.randomUUID();
  const rec={account,id:'lunch',day:'2026-12-09',updatedAt:1000,name:'original'};
  await saveRecord(rec);
  let answer;
  const plan=syncAccount(account,{apiFetch:async path=>path==='/sync' ? new Promise(r=>{answer=r;}) : {}});
  await new Promise(r=>setTimeout(r,25));
  await saveRecord({...rec,updatedAt:3000,name:'corrected milk'});
  answer({records:[{...rec,updatedAt:2000,name:'old milk'}]});
  const merged=await plan;
  assert.equal(merged.records[0].name,'corrected milk');
  assert.equal((await recordsFor(account))[0].name,'corrected milk');
});

test('two devices keep their distinct chat turns without duplicating the shared part',async()=>{
  const account=crypto.randomUUID(), key='chat-day-2026-12-09';
  const shared={id:'a',question:'first',date:10};
  const local={id:'b',question:'offline',date:30};
  const phone={id:'c',question:'phone',date:40};
  await setLocal(account,key,{turns:[shared,local]});
  await setLocal(account,'sync-settings-meta',{[key]:30});
  const writes=[];
  const remote={settings:{[key]:{value:{turns:[shared,phone]},updatedAt:40}}};
  await syncAccount(account,{apiFetch:async(path,opts)=>{
    if (path==='/sync') return remote;
    writes.push(opts.body);
    remote.settings[key]=opts.body;
  }});
  assert.deepEqual((await getLocal(account,key)).turns.map(turn=>turn.id),['a','b','c']);
  assert.equal(writes.length,1);
  assert.deepEqual(writes[0].value.turns.map(turn=>turn.id),['a','b','c']);
  await syncAccount(account,{apiFetch:async(path,opts)=>{
    if (path==='/sync') return remote;
    writes.push(opts.body);
  }});
  assert.equal(writes.length,1);
});

test('saving an entry removes just its own draft, including an earlier single draft', async () => {
  const account = crypto.randomUUID();
  const first = { id:'one', data:{ title:'Rice' } };
  const second = { id:'two', data:{ title:'Milk' }, savedAt:100 };
  await setLocal(account, 'draft', first);
  await editJournal(account, tx => replaceDraft(tx, second.id, second));
  assert.deepEqual(await draftsFor(account), [second, first]);
  await writeEntry(account, { id:first.id, day:'2026-12-12', revision:'r' }, undefined, first.id);
  assert.deepEqual(await draftsFor(account), [second]);
  assert.equal(await getLocal(account, 'draft'), undefined);
  await saveLocalSetting(account, 'settings', { tags:[{ name:'Milk' }] }, second.id);
  assert.deepEqual(await draftsFor(account), []);
  assert.equal((await recordsFor(account)).length, 1);
});

test('a stale open editor cannot undo a newer change or recreate a deleted entry', async () => {
  const account = crypto.randomUUID();
  const row = await writeEntry(account, { id:'milk', revision:'a', day:'2026-12-12' });
  const updated = await writeEntry(account, { ...row, revision:'b' }, row);
  assert.ok(updated.updatedAt > row.updatedAt);
  assert.equal(await writeEntry(account, { ...row, revision:'c' }, row), null);
  assert.equal(await deleteEntry(account, row), null);
  assert.deepEqual(await recordsFor(account), [updated]);
  const deletedAt = await deleteEntry(account, updated);
  assert.ok(deletedAt > updated.updatedAt);
  assert.equal(await writeEntry(account, row, updated), null);
  assert.equal(await writeEntry(account, row), null);
  assert.deepEqual((await getLocal(account, DELETED_META_KEY)), { milk:deletedAt });
  assert.deepEqual(await recordsFor(account), []);
});

test('a failed journal transaction keeps the previous entry and draft together', async () => {
  const account = crypto.randomUUID();
  const draft = { id:'draft', data:{ title:'Tea' } };
  await setLocal(account, 'draft', draft);
  await assert.rejects(editJournal(account, async tx => {
    tx.save({ id:draft.id });
    await replaceDraft(tx, draft.id, null);
    throw Error('Simulated failure');
  }), /Simulated failure/);
  assert.deepEqual(await draftsFor(account), [draft]);
  assert.deepEqual(await recordsFor(account), []);
});

test('a newer edit made during an upload is reflected when the journal returns', async () => {
  const account = crypto.randomUUID();
  const initial = await writeEntry(account, { id:'milk', revision:'x' });
  const {records} = await syncAccount(account, {apiFetch:async path => {
    if (path === '/sync') return { settings:{ draft:{ updatedAt:100, value:{ id:'other',data:{} } } } };
    await writeEntry(account, { ...initial, revision:'y' }, initial);
  }});
  assert.equal(records[0].revision,'y');
  assert.deepEqual(await draftsFor(account), []);
});

test('separate local views append to one conversation, synchronized without leaking drafts', async () => {
  const account = crypto.randomUUID(), key = 'chat-day-2026-12-12';
  await Promise.all(['a','b','c'].map((id,i) => saveLocalSetting(account,key,{turns:[{id,date:i}]})));
  assert.deepEqual((await getLocal(account,key)).turns.map(t => t.id), ['a','b','c']);
  await setLocal(account,'draft-private',{id:'private',data:{}});
  const writes = [];
  await syncAccount(account,{apiFetch:async (path, options) => {
    if (path === '/sync') return {};
    writes.push([path,options.body.value]);
  }});
  assert.deepEqual(writes.map(w => w[0]), ['/settings/'+key]);
  assert.equal(writes[0][1].turns.length,3);
});
