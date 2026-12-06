import { createMealAI } from '../server/deepseek.js';

const COOKIE_NAME = 'fittwin_journal';
const SESSION_DAYS = 30;
const SESSION_TTL_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100_000;

const enc = new TextEncoder();

function isZh(request) {
  return request.headers.get('x-journal-lang') === 'zh';
}

function msg(request, en, zh) {
  return isZh(request) ? zh : en;
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function toBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function timingSafeEqual(aStr, bStr) {
  const a = enc.encode(aStr);
  const b = enc.encode(bStr);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hashPassword(password, saltHex) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  );
  return `pbkdf2:${toHex(salt)}:${toHex(bits)}`;
}

async function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('pbkdf2:')) return false;
  const [, saltHex] = stored.split(':');
  if (!saltHex) return false;
  const actual = await hashPassword(password, saltHex);
  return timingSafeEqual(stored, actual);
}

async function signToken(token, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(token));
  return toBase64Url(sig);
}

function parseCookie(request) {
  const header = request.headers.get('cookie') || '';
  const match = header.split(';').map(x => x.trim()).find(x => x.startsWith(`${COOKIE_NAME}=`));
  return match ? match.slice(COOKIE_NAME.length + 1) : '';
}

async function readSession(request, env) {
  const raw = parseCookie(request);
  if (!raw) return null;
  const [user, end, nonce, signature] = raw.split('.');
  if (!signature || !/^[a-z0-9_-]{3,40}$/.test(user) || !/^\d{13}$/.test(end) || Number(end) <= Date.now()) {
    return null;
  }
  const expected = await signToken(`${user}.${end}.${nonce}`, env.SESSION_SECRET);
  if (!timingSafeEqual(expected, signature)) return null;
  const revoked = await env.DB.prepare('SELECT 1 FROM revoked_sessions WHERE signature = ? AND expires_at > ?')
    .bind(signature, Date.now())
    .first();
  if (revoked) return null;
  return { user, end: Number(end), signature };
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...extraHeaders,
    },
  });
}

async function createSessionCookie(username, env, request) {
  const validUntil = Date.now() + SESSION_TTL_MS;
  const nonce = toBase64Url(crypto.getRandomValues(new Uint8Array(18)));
  const data = `${username}.${validUntil}.${nonce}`;
  const sig = await signToken(data, env.SESSION_SECRET);
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  const cookie = `${COOKIE_NAME}=${data}.${sig}; Max-Age=${SESSION_DAYS * 86400}; Path=/; HttpOnly; SameSite=Lax${secure}`;
  return { validUntil, cookie };
}

function clearSessionCookie(request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

function validateCredentials(body, request) {
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = body?.password;
  if (!/^[a-z0-9_-]{3,40}$/.test(username) || typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return {
      error: msg(
        request,
        'Username must be 3-40 letters, digits, hyphens, or underscores. Password must be 8-128 characters.',
        '用户名用 3–40 位英文字母、数字、短横线或下划线，密码用 8–128 位字符。',
      ),
    };
  }
  return { username, password };
}

async function getDailyUsage(env) {
  const today = new Date().toISOString().slice(0, 10);
  const row = await env.DB.prepare('SELECT count FROM ai_usage WHERE day = ?').bind(today).first();
  return { today, count: row?.count ?? 0 };
}

async function spendBudget(env, dailyLimit) {
  const today = new Date().toISOString().slice(0, 10);
  await env.DB.prepare('INSERT OR IGNORE INTO ai_usage (day, count) VALUES (?, 0)').bind(today).run();
  const updated = await env.DB.prepare('UPDATE ai_usage SET count = count + 1 WHERE day = ? AND count < ?')
    .bind(today, dailyLimit)
    .run();
  if (!updated.meta?.changes) {
    const err = new Error('limit');
    err.status = 429;
    throw err;
  }
}

async function readJsonBody(request) {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > 8 * 1024 * 1024) {
    const err = new Error('too large');
    err.status = 413;
    throw err;
  }
  try {
    return await request.json();
  } catch {
    const err = new Error('bad json');
    err.status = 400;
    throw err;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
      return jsonResponse({ error: 'Server SESSION_SECRET is not configured.' }, 500);
    }

    if (!['GET', 'HEAD'].includes(request.method)) {
      const originHeader = request.headers.get('origin');
      const allowedOrigin = env.JOURNAL_ORIGIN ? new URL(env.JOURNAL_ORIGIN).origin : url.origin;
      if (originHeader && originHeader !== allowedOrigin) {
        return jsonResponse({ error: msg(request, 'Send requests from the journal page.', '请从餐记页面发起请求。') }, 403);
      }
    }

    const dailyLimit = Number(env.AI_DAILY_LIMIT || 30);
    const ai = createMealAI({ key: env.DEEPSEEK_API_KEY, model: env.DEEPSEEK_MODEL || 'deepseek-flash' });

    try {
      if (request.method === 'GET' && url.pathname === '/api/auth/config') {
        return jsonResponse({ inviteRequired: Boolean(env.JOURNAL_INVITE_CODE) });
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/register') {
        const body = await readJsonBody(request);
        const creds = validateCredentials(body, request);
        if (creds.error) return jsonResponse({ error: creds.error }, 400);
        if (env.JOURNAL_INVITE_CODE && (typeof body.invite !== 'string' || !timingSafeEqual(body.invite, env.JOURNAL_INVITE_CODE))) {
          return jsonResponse({ error: msg(request, 'Invalid invite code.', '邀请码有误。') }, 403);
        }
        const hash = await hashPassword(creds.password);
        const inserted = await env.DB.prepare('INSERT OR IGNORE INTO journal_users (username, password_hash) VALUES (?, ?)')
          .bind(creds.username, hash)
          .run();
        if (!inserted.meta?.changes) {
          return jsonResponse({ error: msg(request, 'This username is already taken.', '这个用户名已经注册。') }, 409);
        }
        const { validUntil, cookie } = await createSessionCookie(creds.username, env, request);
        return jsonResponse({ username: creds.username, expires: validUntil }, 200, { 'Set-Cookie': cookie });
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/login') {
        const body = await readJsonBody(request);
        const creds = validateCredentials(body, request);
        if (creds.error) return jsonResponse({ error: creds.error }, 400);
        const row = await env.DB.prepare('SELECT password_hash FROM journal_users WHERE username = ?')
          .bind(creds.username)
          .first();
        const ok = await verifyPassword(creds.password, row?.password_hash);
        if (!ok) {
          return jsonResponse({ error: msg(request, 'Incorrect username or password.', '用户名或密码不正确。') }, 401);
        }
        const { validUntil, cookie } = await createSessionCookie(creds.username, env, request);
        return jsonResponse({ username: creds.username, expires: validUntil }, 200, { 'Set-Cookie': cookie });
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/logout') {
        const session = await readSession(request, env);
        if (session) {
          await env.DB.prepare('INSERT OR REPLACE INTO revoked_sessions (signature, expires_at) VALUES (?, ?)')
            .bind(session.signature, session.end)
            .run();
          await env.DB.prepare('DELETE FROM revoked_sessions WHERE expires_at <= ?').bind(Date.now()).run();
        }
        return new Response(null, {
          status: 204,
          headers: { 'Set-Cookie': clearSessionCookie(request), 'Cache-Control': 'no-store' },
        });
      }

      const session = await readSession(request, env);
      if (!session) {
        return jsonResponse({ error: msg(request, 'Sign in to continue.', '请登录餐记。') }, 401);
      }

      if (request.method === 'GET' && url.pathname === '/api/auth/session') {
        return jsonResponse({ username: session.user, expires: session.end });
      }

      if (request.method === 'GET' && url.pathname === '/api/config') {
        const { count } = await getDailyUsage(env);
        return jsonResponse({
          ai: Boolean(ai),
          questions: Boolean(ai),
          pushKey: '',
          callsUsed: count,
          dailyLimit,
        });
      }

      if (request.method === 'POST' && url.pathname === '/api/estimate') {
        if (!ai) {
          return jsonResponse({ error: msg(request, 'DeepSeek is not configured on this server.', '服务器尚未配置 DeepSeek。') }, 503);
        }
        const body = await readJsonBody(request);
        const { kind, note = '', photo, photos = photo ? [photo] : [], source = 'camera' } = body ?? {};
        if (
          !['food', 'drink', 'both'].includes(kind) ||
          typeof note !== 'string' || note.length > 2400 ||
          !['camera', 'label', 'photo', 'receipt', 'text'].includes(source) ||
          !Array.isArray(photos) || photos.length > 4 ||
          photos.some(image => typeof image !== 'string' || image.length > 1_900_000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image)) ||
          (!photos.length && !note.trim())
        ) {
          return jsonResponse({ error: msg(request, 'Select a photo or describe the food and portion.', '请选照片，或描述食物与份量。') }, 400);
        }
        try {
          await spendBudget(env, dailyLimit);
          const result = await ai.estimate({ kind, note, photos, source, lang: isZh(request) ? 'zh' : 'en' });
          return jsonResponse(Array.isArray(result) ? { items: result } : result);
        } catch (error) {
          if (error.status === 429) {
            return jsonResponse({ error: msg(request, "Today's AI limit has been reached. You can still log manually and view entries.", '今天的 AI 试用额度已用完，可以继续手记和查看记录。') }, 429);
          }
          return jsonResponse({ error: msg(request, 'AI did not return a usable result. Please try again shortly.', 'AI 暂时没有返回可用结果，可以稍后重试。') }, 502);
        }
      }

      if (request.method === 'POST' && url.pathname === '/api/ask') {
        if (!ai) {
          return jsonResponse({ error: msg(request, 'Ask AI is not configured on this server.', '服务器尚未配置 Ask AI。') }, 503);
        }
        const body = await readJsonBody(request);
        const { question, facts, history = [], skill } = body ?? {};
        if (
          typeof question !== 'string' || !question.trim() || question.length > 600 ||
          !Array.isArray(facts) || facts.length > 25 ||
          facts.some(fact => !fact || typeof fact.id !== 'string' || fact.id.length > 100 || typeof fact.text !== 'string' || fact.text.length > 950) ||
          !Array.isArray(history) || history.length > 4 ||
          history.some(turn => typeof turn?.question !== 'string' || turn.question.length > 600 || typeof turn.answer !== 'string' || turn.answer.length > 2400) ||
          (skill != null && (typeof skill !== 'string' || skill.length > 3800))
        ) {
          return jsonResponse({ error: msg(request, 'Check the question and selected meal.', '请检查问题和所选餐食。') }, 400);
        }
        try {
          const { count } = await getDailyUsage(env);
          if (count >= dailyLimit) {
            const err = new Error('limit');
            err.status = 429;
            throw err;
          }
          const spent = [];
          const result = await ai.ask({
            question,
            facts,
            history,
            skill,
            lang: isZh(request) ? 'zh' : 'en',
            spend: () => { spent.push(1); },
          });
          for (let i = 0; i < spent.length; i++) {
            await spendBudget(env, dailyLimit);
          }
          return jsonResponse(result);
        } catch (error) {
          if (error.status === 429) {
            return jsonResponse({ error: msg(request, "Today's AI limit has been reached. You can still log manually and view entries.", '今天的 AI 试用额度已用完，可以继续手记和查看记录。') }, 429);
          }
          return jsonResponse({ error: msg(request, 'AI did not return a usable result. Please try again shortly.', 'AI 暂时没有返回可用结果，可以稍后重试。') }, 502);
        }
      }

      if (url.pathname.startsWith('/api/reminders/')) {
        if (request.method === 'DELETE') return new Response(null, { status: 204 });
        return jsonResponse({ error: msg(request, 'Push notifications are not enabled on this server.', '服务器尚未开启通知推送。') }, 503);
      }

      return jsonResponse({ error: msg(request, 'Endpoint not found.', '请求的功能不存在。') }, 404);
    } catch (error) {
      const status = error.status === 413 ? 413 : error.status === 400 ? 400 : 500;
      if (status === 500) console.error('Worker request failed:', error?.message ?? error);
      return jsonResponse({
        error: status === 413
          ? msg(request, 'This photo is too large.', '这张照片太大。')
          : msg(request, 'Could not complete the request right now.', '暂时无法完成请求。'),
      }, status);
    }
  },
};
