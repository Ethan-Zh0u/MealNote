import test from 'node:test';
import assert from 'node:assert/strict';
import { act, click, host, Login, mount, type, window } from './fixtures/ui.js';
import { authRequestSchema, parseBody } from '../shared/api-schema.js';

for (const [action, inviteRequired] of [['login', true], ['register', false], ['register', true]]) {
  const invited = action === 'register' && inviteRequired;
  test('the ' + action + ' form submits a valid request ' + (invited ? 'with' : 'without') + ' an invite field', async t => {
    const { fetch, FormData } = globalThis;
    t.after(() => Object.assign(globalThis, { fetch, FormData }));
    globalThis.FormData = window.FormData;
    const requests = [];
    globalThis.fetch = async (url, options) => {
      if (url === '/api/auth/config') return Response.json({ inviteRequired });
      const body = JSON.parse(options.body);
      requests.push({ url, method: options.method, fields: Object.keys(body), valid: !!parseBody(authRequestSchema, body) });
      return Response.json({ ok: true });
    };
    let signedIn = false;
    await mount(t, Login, { onLogin: result => { signedIn = result.ok; } });
    if (action === 'register') await click('创建账号');
    const form = host.querySelector('form');
    const fields = ['username', 'password', ...(invited ? ['invite'] : [])];
    for (const name of fields) await type(form.elements.namedItem(name), crypto.randomUUID());
    await act(async () => form.requestSubmit());
    assert.deepEqual(requests, [{ url: '/api/auth/' + action, method: 'POST', fields, valid: true }]);
    assert.equal(signedIn, true);
  });
}
