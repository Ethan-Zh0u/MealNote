import { createHmac, randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { authRequestSchema, parseBody } from '../shared/api-schema.js';

const scrypt = promisify(derive);
const days = 30;
const ttl = days * 24 * 60 * 60 * 1000;
const cookieName = 'fittwin_journal';
const msg = (req, en, zh) => (req.get('x-journal-lang') === 'zh' ? zh : en);

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const result = await scrypt(password, salt, 64);
  return `${salt}:${result.toString('hex')}`;
}

function equal(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function authRoutes(app, { accounts, sessionSecret, origin, invite }) {
  if (Buffer.byteLength(sessionSecret ?? '') < 32) throw new Error('Set SESSION_SECRET to at least 32 characters.');
  const options = { httpOnly: true, sameSite: 'lax', secure: origin ? new URL(origin).protocol === 'https:' : false, path: '/' };
  const expires = () => Date.now() + ttl;
  const sign = token => createHmac('sha256', sessionSecret).update(token).digest('base64url');
  const revoked = new Map();
  let nextSweep = 0;
  async function readSession(req) {
    const cookie = req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith(cookieName + '='));
    const [user, end, nonce, signature] = cookie?.slice(cookieName.length + 1).split('.') ?? [];
    if (!signature || !/^[a-z0-9_-]{3,40}$/.test(user) || Number(end) <= Date.now() ||
        !/^\d{13}$/.test(end) ||
        !equal(sign(`${user}.${end}.${nonce}`), signature)) return null;
    const now = Date.now();
    if (typeof accounts.isSessionRevoked === 'function'
      ? await accounts.isSessionRevoked(signature, now)
      : revoked.has(signature)) return null;
    return { user, end: Number(end), signature };
  }
  async function authenticate(req, res, next) {
    try {
      const session = await readSession(req);
      if (!session) return res.status(401).json({ error: msg(req, 'Sign in to continue.', '请登录餐记。') });
      req.username = session.user;
      req.expires = session.end;
      next();
    } catch (error) { next(error); }
  }
  function start(res, username) {
    const validUntil = expires();
    const data = `${username}.${validUntil}.${randomBytes(18).toString('base64url')}`;
    res.cookie(cookieName, `${data}.${sign(data)}`, { ...options, maxAge: ttl }).json({ username, expires: validUntil });
  }
  let limitReset = 0;
  let attempts = 0;
  function limit(req, res, next) {
    if (Date.now() >= limitReset) {
      attempts = 0;
      limitReset = Date.now() + 60_000;
    }
    if (++attempts > 60) return res.status(429).json({ error: msg(req, 'Too many sign-in attempts. Try again in a minute.', '登录请求太多，请一分钟后再试。') });
    next();
  }
  function credentials(req, res, next) {
    const body = parseBody(authRequestSchema, req.body);
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = body?.password;
    if (!/^[a-z0-9_-]{3,40}$/.test(username) || typeof password !== 'string' ||
        password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: msg(req, 'Username must be 3-40 letters, digits, hyphens, or underscores. Password must be 8-128 characters.', '用户名用 3–40 位英文字母、数字、短横线或下划线，密码用 8–128 位字符。') });
    }
    req.body = body;
    req.username = username;
    req.password = password;
    next();
  }
  app.get('/api/auth/session', authenticate, (req, res) => res.json({ username: req.username, expires: req.expires }));
  app.get('/api/auth/config', (req, res) => res.json({ inviteRequired: Boolean(invite) }));
  app.post('/api/auth/register', limit, credentials, async (req, res) => {
    if (invite && (typeof req.body.invite !== 'string' || !equal(req.body.invite, invite))) {
      return res.status(403).json({ error: msg(req, 'Invalid invite code.', '邀请码有误。') });
    }
    if (!await accounts.add(req.username, await hashPassword(req.password))) {
      return res.status(409).json({ error: msg(req, 'This username is already taken.', '这个用户名已经注册。') });
    }
    start(res, req.username);
  });
  app.post('/api/auth/login', limit, credentials, async (req, res) => {
    const stored = await accounts.hashFor(req.username);
    const actual = await hashPassword(req.password, stored?.split(':')[0] ?? '0'.repeat(32));
    if (!stored || !equal(stored, actual)) return res.status(401).json({ error: msg(req, 'Incorrect username or password.', '用户名或密码不正确。') });
    start(res, req.username);
  });
  app.post('/api/auth/logout', async (req, res, next) => {
    const now = Date.now();
    try {
      const session = await readSession(req);
      if (typeof accounts.revokeSession === 'function') {
        if (session) await accounts.revokeSession(session.signature, session.end);
        if (typeof accounts.sweepRevokedSessions === 'function') await accounts.sweepRevokedSessions(now);
      } else {
        if (now >= nextSweep) {
          for (const [signature, expiresAt] of revoked) if (expiresAt <= now) revoked.delete(signature);
          nextSweep = now + 3600_000;
        }
        if (session) revoked.set(session.signature, session.end);
      }
      res.clearCookie(cookieName, options).sendStatus(204);
    } catch (error) { next(error); }
  });
  return authenticate;
}
