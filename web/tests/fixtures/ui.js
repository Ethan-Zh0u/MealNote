import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { buildSync } from 'esbuild';
import React, { act } from 'react';
import 'fake-indexeddb/auto';

const dom = new JSDOM('<main></main>', { url: 'https://journal.example/' });
const { window } = dom;
Object.assign(globalThis, { window, document:window.document, localStorage:window.localStorage,
  IS_REACT_ACT_ENVIRONMENT:true, location:window.location });
window.HTMLElement.prototype.scrollIntoView = () => {};
window.scrollTo = () => {};
window.HTMLElement.prototype.scrollTo = () => {};
window.matchMedia = () => ({matches:true});
globalThis.requestAnimationFrame = cb => setTimeout(()=>cb(performance.now()+500),0);
globalThis.cancelAnimationFrame = clearTimeout;
localStorage.setItem('fittwin-journal-lang','zh');
const { createRoot } = await import('react-dom/client');
const code = buildSync({
  stdin: { contents: "export { Login } from './src/Login.jsx'; export { Journal } from './src/Journal.jsx'; export { Conversation } from './src/Conversation.jsx'; export { EntryDetails } from './src/EntryDetails.jsx'; export { Supplement } from './src/JournalTools.jsx'; export { RecordEditor } from './src/RecordEditor.jsx'; export { ItemInputs } from './src/ItemInputs.jsx'; export { LabelEditor } from './src/NutritionInput.jsx'; export { PendingDrink } from './src/JournalTools.jsx'; export { WaterLog } from './src/WaterLog.jsx'; export { LanguageProvider } from './src/i18n.js';", resolveDir: process.cwd() },
  bundle: true, platform:'node', packages:'external', write:false, loader:{'.png':'empty'},
}).outputFiles[0].text;
const mod = {exports:{}};
Function('require','module','exports', code)(createRequire(import.meta.url),mod,mod.exports);
const { Login, Journal, Conversation, EntryDetails, LanguageProvider, Supplement, RecordEditor, LabelEditor, ItemInputs, PendingDrink, WaterLog } = mod.exports;
const day = '2026-12-12';
const host = document.querySelector('main');
export function visibleText(element) {
  const copy = element.cloneNode(true);
  copy.querySelectorAll('[hidden],.sr-only').forEach(node => node.remove());
  return copy.textContent;
}
async function mount(t, type, props) {
  const root = createRoot(host);
  await act(async()=>root.render(React.createElement(LanguageProvider,{},React.createElement(type,props))));
  t.after(async()=>act(async()=>root.unmount()));
  if (type === Journal) await until(()=>host.querySelector('.journal[aria-busy=false]'), 'Local journal did not load');
  await act(async()=>{ await wait(15); });
}
const button = text => [...host.querySelectorAll('button')].find(b=>!b.closest('[hidden],[inert]') &&
  (b.textContent.trim() === text || b.getAttribute('aria-label') === text ||
    b.querySelector('.meal-row-action')?.textContent.trim() === text));
async function click(text) {
  const target = button(text);
  assert.ok(target && !target.disabled,text+' in '+host.textContent);
  await act(async()=>target.click());
  // IndexedDB commits on a later event loop turn. Wait for busy controls.
  for (let i=0; i<100 && text!=='发送' && target.isConnected && target.disabled; i++) {
    await act(async()=>{ await wait(5); });
  }
}
async function type(input, text) {
  assert.ok(input, 'missing input');
  await act(async()=>{
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value').set.call(input,text);
    input.dispatchEvent(new window.Event('input',{bubbles:true}));
  });
}
export async function send(text) {
  await type([...host.querySelectorAll('.chat-composer textarea')].find(el=>!el.closest('[hidden]')), text);
  await until(()=>button('发送') && !button('发送').disabled, 'Send did not become enabled');
  await click('发送');
}
async function say(text) {
  await send(text);
  await until(() => ![...host.querySelectorAll('.chat-log[aria-busy=true]')].some(log => !log.closest('[hidden]')),
    'Answer did not settle');
}
function conversation(t, api, overrides={}) {
  globalThis.fetch = async (url,options) => {
    if (url.startsWith('/api/settings/')) return Response.json({});
    assert.equal(url,'/api/ask');
    return Response.json(await api(JSON.parse(options.body)));
  };
  return mount(t, Conversation, { day, todayDay:day, account:crypto.randomUUID(), view:'day',
    config:{questions:true,ai:true}, settings:{}, rows:[], allRecords:[], ...overrides });
}

async function until(condition, message='UI did not settle') {
  for (let i=0; i<100 && !condition(); i++) await act(async()=>{ await wait(5); });
  assert.ok(condition(), message);
}

export { React, act, window, createRoot, Login, Journal, Conversation, EntryDetails, LanguageProvider, Supplement,
  RecordEditor, LabelEditor, ItemInputs, PendingDrink, WaterLog, mount, host, day, button, click, type, say, conversation, until };
