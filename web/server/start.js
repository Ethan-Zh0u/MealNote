import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import webPush from 'web-push';
import { createJournal } from './app.js';
import { createMealAI } from './deepseek.js';
import { openAccounts } from './store.js';

function resolveLocalSessionSecret() {
  const secretPath = fileURLToPath(new URL('../data/.session-secret', import.meta.url));
  if (existsSync(secretPath)) {
    const stored = readFileSync(secretPath, 'utf8').trim();
    if (Buffer.byteLength(stored) >= 32) return stored;
  }
  const generated = randomBytes(32).toString('hex');
  mkdirSync(dirname(secretPath), { recursive: true });
  writeFileSync(secretPath, `${generated}\n`, { mode: 0o600 });
  return generated;
}

const env = process.env;
const port = Number(env.PORT || 8787);
const origin = env.JOURNAL_ORIGIN ? new URL(env.JOURNAL_ORIGIN).origin : '';
if (origin && (!origin.startsWith('https://') || (env.JOURNAL_INVITE_CODE?.length ?? 0) < 12)) {
  throw new Error('Set an HTTPS JOURNAL_ORIGIN and a JOURNAL_INVITE_CODE of at least 12 characters.');
}
const sessionSecret = env.SESSION_SECRET || (origin ? '' : resolveLocalSessionSecret());
const vapid = env.VAPID_SUBJECT && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY;
if (vapid) webPush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
const accounts = await openAccounts(env.DATABASE_URL);
const ai = createMealAI({ key: env.DEEPSEEK_API_KEY, model: env.DEEPSEEK_MODEL });
const app = createJournal({
  accounts, origin, invite: env.JOURNAL_INVITE_CODE, sessionSecret,
  pushKey: vapid ? env.VAPID_PUBLIC_KEY : '',
  sendPush: vapid ? (sub, payload) => webPush.sendNotification(sub, JSON.stringify(payload), {
    TTL: 600, timeout: 8_000, topic: payload.tag.replace(/[^a-z0-9-]/gi, '').slice(-32),
  }) : null,
  estimate: ai?.estimate, ask: ai?.ask,
  reminderPath: fileURLToPath(new URL('../data/reminders.json', import.meta.url)),
  dist: fileURLToPath(new URL('../dist', import.meta.url)),
});

app.listen(port, '127.0.0.1', () => {
  const storage = env.DATABASE_URL ? 'PostgreSQL' : 'local SQLite (data/journal.sqlite)';
  console.log(`FitTwin Journal at http://localhost:${port}. Storage: ${storage}. DeepSeek ${env.DEEPSEEK_API_KEY ? 'configured' : 'off'}. Web Push ${vapid ? 'configured' : 'off'}.`);
});
