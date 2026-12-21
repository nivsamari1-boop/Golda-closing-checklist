import crypto from 'node:crypto';

export const SESSION_COOKIE = 'golda_manager';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_LOGIN_FAILURES = 8;

const PIN_COMPARE_KEY = crypto.randomBytes(32);

export function readManagerPin(source = process.env.MANAGER_PIN) {
  return String(source ?? '').trim();
}

export function pinsEqual(submitted, expected) {
  const left = crypto.createHmac('sha256', PIN_COMPARE_KEY).update(String(submitted ?? '')).digest();
  const right = crypto.createHmac('sha256', PIN_COMPARE_KEY).update(String(expected ?? '')).digest();
  return crypto.timingSafeEqual(left, right);
}

export function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    const raw = part.slice(index + 1).trim();
    try {
      cookies[key] = decodeURIComponent(raw);
    } catch {
      cookies[key] = raw;
    }
  }
  return cookies;
}

export function createSessionId() {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionId(sessionId) {
  return crypto.createHash('sha256').update(String(sessionId)).digest('hex');
}

export function pinFingerprint(pin) {
  return crypto.createHmac('sha256', 'golda-piano-manager-pin-v1').update(pin).digest('hex');
}

export function fingerprintsEqual(left, right) {
  const actualBuf = Buffer.from(String(left ?? ''));
  const expectedBuf = Buffer.from(String(right ?? ''));
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function sessionCookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(req.secure),
    path: '/',
    maxAge: SESSION_TTL_MS,
  };
}

export function setSessionCookie(req, res, token) {
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req));
}

export function clearSessionCookie(req, res) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(req.secure),
    path: '/',
  });
}

export function createLoginRateLimiter({
  windowMs = LOGIN_WINDOW_MS,
  maxFailures = MAX_LOGIN_FAILURES,
} = {}) {
  const attempts = new Map();

  function prune(now) {
    for (const [key, entry] of attempts) {
      if (now - entry.startedAt > windowMs) attempts.delete(key);
    }
  }

  return {
    status(key, now = Date.now()) {
      prune(now);
      const entry = attempts.get(key);
      if (!entry) return { blocked: false, remaining: maxFailures };
      if (entry.count >= maxFailures) {
        return {
          blocked: true,
          retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - entry.startedAt)) / 1000)),
        };
      }
      return { blocked: false, remaining: maxFailures - entry.count };
    },
    fail(key, now = Date.now()) {
      prune(now);
      const entry = attempts.get(key);
      if (!entry) {
        attempts.set(key, { startedAt: now, count: 1 });
        return;
      }
      entry.count += 1;
    },
    succeed(key) {
      attempts.delete(key);
    },
  };
}

export function clientKey(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}
