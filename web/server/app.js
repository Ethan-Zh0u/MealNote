import { storeSetting } from './setting-store.js';
import { storeRecord } from './record-store.js';
import { validCalendarDay } from '../shared/journal-date.js';
import express from 'express';
import { resolve } from 'node:path';
import { reminders } from './reminders.js';
import { authRoutes } from './auth.js';
import { createAiGate } from '../shared/ai-gate.js';
import {
  askRequestSchema,
  estimateRequestSchema,
  parseBody,
  parseRecordDeleteBody,
  recordPutSchema,
  reminderPutSchema,
  settingPutSchema,
  validRequestTimestamp,
} from '../shared/api-schema.js';

const id = /^[a-f0-9-]{36}$/i;
const syncId = /^[a-zA-Z0-9_-]{1,80}$/;
const syncKey = /^[a-zA-Z0-9_:-]{1,80}$/;
const isZh = req => req.get('x-journal-lang') === 'zh';
const msg = (req, en, zh) => (isZh(req) ? zh : en);
const validTimestamp = validRequestTimestamp;

function createMemorySync() {
  const records = new Map();
  const settings = new Map();
  return {
    async sync(username) {
      const userRecs = records.get(username) ?? new Map();
      const out = [];
      const deleted = [];
      for (const [recId, row] of userRecs.entries()) {
        if (row.deletedAt) deleted.push({ id: recId, deletedAt: row.deletedAt });
        else out.push({ ...JSON.parse(row.payload), id: recId, day: row.day, account: username, updatedAt: row.updatedAt });
      }
      const userSets = settings.get(username) ?? new Map();
      const setOut = {};
      for (const [key, row] of userSets.entries()) {
        setOut[key] = { value: JSON.parse(row.payload), updatedAt: row.updatedAt };
      }
      return { records: out, deleted, settings: setOut };
    },
    async record(username, recId) {
      const row = records.get(username)?.get(recId);
      return row && { payload:row.payload, updated_at:row.updatedAt, deleted_at:row.deletedAt };
    },
    async putRecord(username, recId, recDay, updatedAt, serialized, expected) {
      if (!records.has(username)) records.set(username, new Map());
      const userRecs = records.get(username);
      const existing = userRecs.get(recId);
      if (existing && (updatedAt <= existing.updatedAt || existing.deletedAt || expected !== existing.updatedAt)) return false;
      userRecs.set(recId, { day: recDay, updatedAt, deletedAt: null, payload: serialized });
      return true;
    },
    async deleteRecord(username, recId, deletedAt) {
      if (!records.has(username)) records.set(username, new Map());
      const userRecs = records.get(username);
      const existing = userRecs.get(recId);
      if (existing && deletedAt < existing.updatedAt) return false;
      userRecs.set(recId, { day: '', updatedAt: deletedAt, deletedAt, payload: '{}' });
      return true;
    },
    async setting(username, key) {
      const row = settings.get(username)?.get(key);
      return row && { payload:row.payload, updated_at:row.updatedAt };
    },
    async putSetting(username, key, updatedAt, serialized, expected = null) {
      if (!settings.has(username)) settings.set(username, new Map());
      const userSets = settings.get(username);
      const existing = userSets.get(key);
      if (existing && (updatedAt < existing.updatedAt || (expected != null && existing.updatedAt !== expected))) return false;
      userSets.set(key, { updatedAt, payload: serialized });
      return true;
    },
  };
}

function validPush(subscription) {
  if (!subscription || typeof subscription.endpoint !== 'string' || subscription.endpoint.length > 2048) return false;
  try {
    const url = new URL(subscription.endpoint);
    const provider = /^(?:[a-z0-9-]+\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/i;
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      provider.test(url.hostname) && /^[\w-]{86,90}$/.test(subscription.keys?.p256dh ?? '') &&
      /^[\w-]{20,24}$/.test(subscription.keys?.auth ?? '');
  } catch {
    return false;
  }
}

export function createJournal({ accounts, sessionSecret, origin = '', invite, estimate, ask, pushKey, sendPush, reminderDelay = 20 * 60_000, reminderPath, dist }) {
  const app = express();
  app.disable('x-powered-by');
  const syncStore = typeof accounts?.sync === 'function' ? accounts : createMemorySync();
  const aiGate = createAiGate();
  const pending = reminders(reminderPath, sendPush, reminderDelay, async key=>{
    const [user, entry] = key.split(':');
    const row = await syncStore.record(user,entry);
    // Older clients can schedule a reminder before uploading the entry.
    if (!row) return true;
    if (row.deleted_at) return false;
    try { return JSON.parse(row.payload).pending === true; }
    catch { return false; }
  });

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    if (!origin && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.get('host') ?? '')) {
      return res.status(403).send('Set JOURNAL_ORIGIN before sharing this server.');
    }
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      const target = origin || `http://${req.get('host')}`;
      if (req.get('origin') && req.get('origin') !== target) {
        return res.status(403).json({ error: msg(req, 'Send requests from the journal page.', '请从餐记页面发起请求。') });
      }
    }
    next();
  });
  app.use(express.json({ limit: '8mb' }));
  const authenticate = authRoutes(app, { accounts, sessionSecret, origin, invite });
  app.get('/health', (_req, res) => res.json({ ok:true }));
  app.get('/api/config', authenticate, (_req, res) => res.json({ ai: Boolean(estimate), questions: Boolean(ask), pushKey: pushKey ?? '', sync: true }));
  app.get('/api/sync', authenticate, async (req, res, next) => {
    try {
      res.json(await syncStore.sync(req.username));
    } catch (error) { next(error); }
  });
  app.put('/api/records/:id', authenticate, async (req, res, next) => {
    const recordId = req.params.id;
    const body = parseBody(recordPutSchema, req.body);
    const record = body?.record;
    if (!syncId.test(recordId)) return res.status(400).json({ error: msg(req, 'Invalid record id.', '记录编号无效。') });
    if (!body) {
      return res.status(400).json({ error: msg(req, 'Invalid meal record.', '记录格式无效。') });
    }
    const updatedAt = validTimestamp(body.updatedAt ?? record.updatedAt);
    if (updatedAt == null) return res.status(400).json({ error: msg(req, 'Invalid record timestamp.', '记录时间无效。') });
    const stored = { ...record, id: recordId, account: req.username, updatedAt };
    try {
      const result = await storeRecord(stored,
        () => syncStore.record(req.username,recordId),
        (...args) => syncStore.putRecord(req.username,recordId,...args));
      if (result.status === 413) return res.status(413).json({ error: msg(req, 'This entry is too large to sync.', '这条记录太大，无法同步。') });
      if (result.status === 409) return res.status(409).json({ error: msg(req, 'Sync again to merge recent changes.', '有新的更改，请重新同步。') });
      res.json({ ok:true, updatedAt:result.updatedAt, refresh:result.refresh });
    } catch (error) { next(error); }
  });
  app.delete('/api/records/:id', authenticate, async (req, res, next) => {
    const recordId = req.params.id;
    const body = parseRecordDeleteBody(req.body);
    if (!syncId.test(recordId)) return res.status(400).json({ error: msg(req, 'Invalid record id.', '记录编号无效。') });
    if (!body) return res.status(400).json({ error: msg(req, 'Invalid delete request.', '删除请求格式无效。') });
    const deletedAt = validTimestamp(body?.deletedAt);
    if (deletedAt == null) return res.status(400).json({ error: msg(req, 'Invalid deletion timestamp.', '删除时间无效。') });
    try {
      const applied = await syncStore.deleteRecord(req.username, recordId, deletedAt);
      if (applied === false) return res.json({ ok:true, refresh:true });
      res.sendStatus(204);
    } catch (error) { next(error); }
  });
  app.put('/api/settings/:key', authenticate, async (req, res, next) => {
    const key = req.params.key;
    const body = parseBody(settingPutSchema, req.body);
    if (!syncKey.test(key)) return res.status(400).json({ error: msg(req, 'Invalid setting key.', '设置项无效。') });
    if (!body) {
      return res.status(400).json({ error: msg(req, 'Invalid setting value.', '设置内容无效。') });
    }
    const updatedAt = validTimestamp(body.updatedAt);
    if (updatedAt == null) return res.status(400).json({ error: msg(req, 'Invalid setting timestamp.', '设置时间无效。') });
    try {
      const result = await storeSetting(key, { value:body.value, updatedAt },
        () => syncStore.setting(req.username, key),
        (...args) => syncStore.putSetting(req.username, key, ...args));
      if (result.status === 413) return res.status(413).json({ error:msg(req, 'Settings payload is too large.', '设置数据太大。') });
      if (result.status === 409) return res.status(409).json({ error:msg(req, 'Sync again to merge recent changes.', '有新的更改，请重新同步。') });
      res.json({ ok:true, updatedAt:result.updatedAt, refresh:result.refresh });
    } catch (error) { next(error); }
  });
  function modelFailure(req, res) {
    return res.status(502).json({ error: msg(req, 'AI did not return a usable result. Please try again shortly.', 'AI 暂时没有返回可用结果，可以稍后重试。') });
  }
  app.post('/api/estimate', authenticate, async (req, res) => {
    if (!estimate) return res.status(503).json({ error: msg(req, 'DeepSeek is not configured on this server.', '服务器尚未配置 DeepSeek。') });
    const body = parseBody(estimateRequestSchema, req.body);
    const { kind, note = '', photo, photos = photo ? [photo] : [], source = 'camera' } = body ?? {};
    if (!body) {
      return res.status(400).json({ error: msg(req, 'Select a photo or describe the food and portion.', '请选照片，或描述食物与份量。') });
    }
    const release = aiGate.acquire(req.username);
    if (!release) return res.status(429).json({ error: msg(req, 'Too many AI requests are already running. Try again shortly.', '已有太多 AI 请求正在处理，请稍后再试。') });
    try {
      const result = await estimate({ kind, note, photos, source, lang: isZh(req) ? 'zh' : 'en' });
      res.json(Array.isArray(result) ? { items: result } : result);
    } catch {
      modelFailure(req, res);
    } finally { release(); }
  });
  app.post('/api/ask', authenticate, async (req, res) => {
    if (!ask) return res.status(503).json({ error: msg(req, 'Ask AI is not configured on this server.', '服务器尚未配置 Ask AI。') });
    const body = parseBody(askRequestSchema, req.body);
    const { question, facts, history = [], skill, scope = 'meal' } = body ?? {};
    if (!body) {
      return res.status(400).json({ error: msg(req, 'Check the question and selected meal.', '请检查问题和所选餐食。') });
    }
    const release = aiGate.acquire(req.username);
    if (!release) return res.status(429).json({ error: msg(req, 'Too many AI requests are already running. Try again shortly.', '已有太多 AI 请求正在处理，请稍后再试。') });
    try {
      res.json(await ask({ question, facts, history, skill, scope, lang: isZh(req) ? 'zh' : 'en' }));
    } catch {
      modelFailure(req, res);
    } finally { release(); }
  });
  app.put('/api/reminders/:id', authenticate, (req, res) => {
    const body = parseBody(reminderPutSchema, req.body);
    const { date, subscription } = body ?? {};
    if (!sendPush) return res.status(503).json({ error: msg(req, 'Push notifications are not enabled on this server.', '服务器尚未开启通知推送。') });
    if (!id.test(req.params.id) || !validCalendarDay(date) || !validPush(subscription)) {
      return res.status(400).json({ error: msg(req, 'Could not schedule reminder. Check notification permission.', '无法登记提醒，请检查通知权限。') });
    }
    const entry = req.params.id;
    try {
      const due = pending.schedule(`${req.username}:${entry}`, {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
      }, {
        title: msg(req, 'FitTwin Food Journal', 'FitTwin 餐记'),
        body: msg(req, 'How much did you drink? Tap to confirm.', '这杯喝了多少？点开确认。'),
        url: `/?day=${date}&drink=${entry}`, tag: `drink-${entry}`,
      });
      res.json({ due });
    } catch (error) {
      if (error.status === 429) return res.status(429).json({ error: msg(req, 'Reminder queue is full.', '提醒队列已满。') });
      throw error;
    }
  });
  app.delete('/api/reminders/:id', authenticate, (req, res) => {
    pending.cancel(`${req.username}:${req.params.id}`);
    res.sendStatus(204);
  });
  app.use('/api', (req, res) => res.status(404).json({ error: msg(req, 'Endpoint not found.', '请求的功能不存在。') }));
  if (dist) {
    app.use('/assets', express.static(resolve(dist, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(dist, { maxAge: 0 }));
  }
  app.use((error, req, res, next) => {
    const status = [400, 401, 403, 404, 409, 413, 429].includes(error.status) ? error.status : 500;
    if (status === 500) console.error('Journal request failed:', error.code ?? error.name);
    res.status(status).json({
      error: status === 413
        ? msg(req, 'The request body is too large.', '请求内容太大。')
        : msg(req, 'Could not complete the request right now.', '暂时无法完成请求。'),
    });
  });
  return app;
}
