import test from 'node:test';
import assert from 'node:assert/strict';
import { activateRelease, canSwitch, checkRelease } from '../src/appUpdate.js';

const current = 'aaaaaaaaaaaaaaaa', next = 'bbbbbbbbbbbbbbbb';
test('switch only on a loaded, idle home without unsaved text or reviews', () => {
  const home = { localReady:true, pages:[], askDrafts:{}, syncState:'synced', offline:false };
  assert.ok(canSwitch(home));
  for (const change of [{ pages:['capture'] }, { pages:['settings'] }, { askDrafts:{ day:{ text:'draft' } } },
    { askDrafts:{ food:{ preview:{} } } }, { localReady:false }, { offline:true },
    { syncState:'syncing' }, { syncState:'error' }, { moreOpen:true }, { homeBusy:true }, { pendingWrites:2 }]) {
    assert.equal(canSwitch({ ...home, ...change }), false);
  }
});

test('check without HTTP cache and wait for the matching installed release', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/version.json');
    assert.equal(options.cache, 'no-store');
    return Response.json({ version:next });
  });
  let updates = 0;
  const candidate = Object.assign(new EventTarget(), {
    state:'installing',
    postMessage(message, [port]) {
      assert.equal(message, 'journal-version');
      assert.equal(this.state, 'activated');
      port.postMessage(next);
      port.close();
    },
  });
  const registration = {
    installing:candidate,
    async update() {
      updates++;
      setTimeout(() => {
        candidate.state = 'activated';
        candidate.dispatchEvent(new Event('statechange'));
      }, 10);
    },
  };
  assert.equal(await checkRelease(next, registration), null);
  assert.equal(updates, 0);
  assert.equal(await checkRelease(current, registration), next);
  assert.equal(updates, 1);
});

test('a failed installation or missing version never authorizes a reload', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ version:next }));
  const installing = Object.assign(new EventTarget(), { state:'redundant' });
  await assert.rejects(checkRelease(current, { update:async () => {}, installing }));
  mock.mock.mockImplementation(async () => Response.json({}));
  await assert.rejects(checkRelease(current, null));
});

test('installation waits for an idle state before activation', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ version:next }));
  const candidate = Object.assign(new EventTarget(), {
    state:'installing',
    postMessage(message, [port]) {
      assert.equal(message, 'journal-version');
      port.postMessage(next);
      port.close();
    },
  });
  const registration = {
    installing:candidate,
    async update() {
      setTimeout(() => {
        candidate.state = 'installed';
        candidate.dispatchEvent(new Event('statechange'));
      }, 5);
    },
  };
  assert.equal(await checkRelease(current, registration), next);
  candidate.postMessage = (message, [port] = []) => {
    if (message === 'journal-version') {
      port.postMessage(next);
      port.close();
      return;
    }
    assert.equal(message, 'SKIP_WAITING');
    setTimeout(() => {
      candidate.state = 'activated';
      candidate.dispatchEvent(new Event('statechange'));
    }, 5);
  };
  await activateRelease(next, registration);
});
