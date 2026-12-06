import express from 'express';
import { resolve } from 'node:path';
import { reminders } from './reminders.js';
import { authRoutes } from './auth.js';

const id = /^[a-f0-9-]{36}$/i;
const day = /^\d{4}-\d{2}-\d{2}$/;
const isZh = req => req.get('x-journal-lang') === 'zh';
const msg = (req, en, zh) => (isZh(req) ? zh : en);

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

export function createJournal({ accounts, sessionSecret, origin = '', invite, estimate, ask, aiLimit = 30, pushKey, sendPush, reminderDelay = 20 * 60_000, reminderPath, dist }) {
  const app = express();
  app.disable('x-powered-by');
  const pending = reminders(reminderPath, sendPush, reminderDelay);
  const aiBudget = { day: '', count: 0 };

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
  app.get('/api/config', authenticate, (req, res) => res.json({ ai: Boolean(estimate), questions: Boolean(ask), pushKey, callsUsed: aiBudget.day === new Date().toISOString().slice(0, 10) ? aiBudget.count : 0, dailyLimit: aiLimit }));
  function spend() {
    const today = new Date().toISOString().slice(0, 10);
    if (aiBudget.day !== today) Object.assign(aiBudget, { day: today, count: 0 });
    if (aiBudget.count >= aiLimit) throw Object.assign(new Error('limit'), { status: 429 });
    aiBudget.count++;
  }
  function modelFailure(error, req, res) {
    if (error.status === 429) {
      return res.status(429).json({ error: msg(req, "Today's AI limit has been reached. You can still log manually and view entries.", '今天的 AI 试用额度已用完，可以继续手记和查看记录。') });
    }
    return res.status(502).json({ error: msg(req, 'AI did not return a usable result. Please try again shortly.', 'AI 暂时没有返回可用结果，可以稍后重试。') });
  }
  app.post('/api/estimate', authenticate, async (req, res) => {
    if (!estimate) return res.status(503).json({ error: msg(req, 'DeepSeek is not configured on this server.', '服务器尚未配置 DeepSeek。') });
    const { kind, note = '', photo, photos = photo ? [photo] : [], source = 'camera' } = req.body ?? {};
    if (!['food', 'drink', 'both'].includes(kind) || typeof note !== 'string' || note.length > 2400 ||
        !['camera', 'label', 'photo', 'receipt', 'text'].includes(source) || !Array.isArray(photos) ||
        photos.length > 4 || photos.some(image => typeof image !== 'string' || image.length > 1_900_000 ||
          !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image)) ||
        (!photos.length && !note.trim())) {
      return res.status(400).json({ error: msg(req, 'Select a photo or describe the food and portion.', '请选照片，或描述食物与份量。') });
    }
    try {
      spend();
      const result = await estimate({ kind, note, photos, source, spend, lang: isZh(req) ? 'zh' : 'en' });
      res.json(Array.isArray(result) ? { items: result } : result);
    } catch (error) {
      modelFailure(error, req, res);
    }
  });
  app.post('/api/ask', authenticate, async (req, res) => {
    if (!ask) return res.status(503).json({ error: msg(req, 'Ask AI is not configured on this server.', '服务器尚未配置 Ask AI。') });
    const { question, facts, history = [], skill, scope = 'meal' } = req.body ?? {};
    if (!['meal', 'day'].includes(scope) || typeof question !== 'string' || !question.trim() || question.length > 600 ||
        !Array.isArray(facts) || facts.length > 25 ||
        facts.some(fact => !fact || typeof fact.id !== 'string' || fact.id.length > 100 ||
          typeof fact.text !== 'string' || fact.text.length > 950) ||
        !Array.isArray(history) || history.length > 4 ||
        history.some(turn => typeof turn?.question !== 'string' || turn.question.length > 600 ||
          typeof turn.answer !== 'string' || turn.answer.length > 2400) ||
        (skill != null && (typeof skill !== 'string' || skill.length > 3800))) {
      return res.status(400).json({ error: msg(req, 'Check the question and selected meal.', '请检查问题和所选餐食。') });
    }
    try {
      res.json(await ask({ question, facts, history, skill, scope, spend, lang: isZh(req) ? 'zh' : 'en' }));
    } catch (error) {
      modelFailure(error, req, res);
    }
  });
  app.put('/api/reminders/:id', authenticate, (req, res) => {
    const { date, subscription } = req.body ?? {};
    if (!sendPush) return res.status(503).json({ error: msg(req, 'Push notifications are not enabled on this server.', '服务器尚未开启通知推送。') });
    if (!id.test(req.params.id) || typeof date !== 'string' || !day.test(date) || !validPush(subscription)) {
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
    const status = error.status === 413 ? 413 : error.status === 400 ? 400 : 500;
    if (status === 500) console.error('Journal request failed:', error.code ?? error.name);
    res.status(status).json({
      error: status === 413
        ? msg(req, 'This photo is too large.', '这张照片太大。')
        : msg(req, 'Could not complete the request right now.', '暂时无法完成请求。'),
    });
  });
  return app;
}
