import crypto from 'crypto';
import { config } from '../config/env.js';

export const CSRF_COOKIE_NAME = 'trustvault_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function signNonce(nonce) {
  return crypto.createHmac('sha256', config.cookieSecret).update(nonce).digest('hex');
}

export function getCsrfCookieOptions() {
  const secure = config.isProd || config.isVercel;
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    ...(secure ? { partitioned: true } : {}),
    path: '/',
    maxAge: 4 * 60 * 60 * 1000
  };
}

/**
 * Issues an HttpOnly CSRF secret cookie (nonce) and returns the HMAC-signed token
 * (`nonce.signature`) to be sent by the SPA in the `X-CSRF-Token` header.
 */
export function issueCsrfToken(res) {
  const nonce = crypto.randomBytes(32).toString('hex');
  const signature = signNonce(nonce);
  res.cookie(CSRF_COOKIE_NAME, nonce, getCsrfCookieOptions());
  return `${nonce}.${signature}`;
}

/**
 * Verifies a signed double-submit CSRF token pair using timing-safe comparisons.
 */
export function verifyCsrfTokenPair(cookieNonce, headerToken) {
  if (typeof cookieNonce !== 'string' || typeof headerToken !== 'string') {
    return false;
  }
  const parts = headerToken.split('.');
  if (parts.length !== 2) {
    return false;
  }
  const [headerNonce, headerSignature] = parts;
  if (!headerNonce || !headerSignature || headerNonce.length !== cookieNonce.length) {
    return false;
  }

  const nonceBufA = Buffer.from(cookieNonce, 'utf8');
  const nonceBufB = Buffer.from(headerNonce, 'utf8');
  if (nonceBufA.length !== nonceBufB.length || !crypto.timingSafeEqual(nonceBufA, nonceBufB)) {
    return false;
  }

  const expectedSig = signNonce(cookieNonce);
  const sigBufA = Buffer.from(expectedSig, 'hex');
  let sigBufB;
  try {
    sigBufB = Buffer.from(headerSignature, 'hex');
  } catch {
    return false;
  }

  if (sigBufA.length === 0 || sigBufA.length !== sigBufB.length) {
    return false;
  }

  return crypto.timingSafeEqual(sigBufA, sigBufB);
}

/**
 * Protects cookie-authenticated state-changing endpoints against CSRF:
 * 1. If an Origin header is present, verifies it strictly matches config.frontendUrl.
 * 2. When an auth cookie is present on state-changing requests, requires a valid
 *    HMAC-signed double-submit X-CSRF-Token matching the HttpOnly trustvault_csrf cookie.
 */
export function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const origin = req.headers.origin;
  if (origin && !config.allowedOrigins.includes(origin)) {
    return res.status(403).json({ error: 'CSRF validation failed: untrusted request origin.' });
  }

  const hasAuthCookie = Boolean(req.cookies?.trustvault_token);
  if (!hasAuthCookie) {
    return next();
  }

  const cookieNonce = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.headers[CSRF_HEADER_NAME];

  if (!verifyCsrfTokenPair(cookieNonce, headerToken)) {
    return res.status(403).json({ error: 'CSRF validation failed: missing or invalid CSRF token.' });
  }

  return next();
}
