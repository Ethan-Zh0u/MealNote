import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { getLocal, recordsFor, saveRecord, setLocal } from '../src/local.js';
import { DELETED_META_KEY, mergeSyncState, syncAccount } from '../src/sync.js';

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
    const afterDelete = await store.sync('alice');
    assert.equal(afterDelete.records.length, 0);
    assert.deepEqual(afterDelete.deleted, [{ id: 'rec-1', deletedAt: 3000 }]);
  } finally {
    await store.close();
  }
});
