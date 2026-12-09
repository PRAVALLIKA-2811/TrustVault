import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { User } from '../models/User.js';
import {
  AUTH_COOKIE_NAME,
  getAuthCookieOptions,
  signAuthToken
} from '../middleware/auth.js';
import {
  CSRF_COOKIE_NAME,
  getCsrfCookieOptions,
  issueCsrfToken
} from '../middleware/csrf.js';
import { appendAuditLog } from '../services/auditService.js';
import {
  extractRequestContext,
  isValidEmail,
  normalizeEmail,
  validatePasswordStrength
} from '../utils/sanitize.js';

const BCRYPT_ROUNDS = config.isTest ? 8 : 12;
// Precomputed dummy bcrypt hash used to equalize login response timing for non-existent emails
const DUMMY_BCRYPT_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8uW7k5e1h8H3z1X6fQ4a6bQ8uX2Z9K';

function sanitizeUserResponse(user) {
  return {
    id: user._id.toString(),
    _id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt
  };
}

export async function register(req, res, next) {
  try {
    const { name, email, password, role } = req.body || {};

    // Reject explicit privilege escalation attempts during self-registration
    if (role !== undefined && role !== 'user') {
      await appendAuditLog({
        actorId: null,
        action: 'ACCESS_DENIED',
        result: 'DENIED',
        metadata: {
          ...extractRequestContext(req),
          attemptedEmail: normalizeEmail(email),
          attemptedRole: String(role),
          reason: 'Attempted self-registration with elevated role'
        }
      });
      return res.status(403).json({
        error: 'Role assignment is restricted. Users cannot register as administrators.'
      });
    }

    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
      return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
    }

    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    const passwordCheck = validatePasswordStrength(password);
    if (!passwordCheck.valid) {
      return res.status(400).json({ error: passwordCheck.message });
    }

    const normalizedEmail = normalizeEmail(email);
    const existing = await User.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    // Always force role: 'user' regardless of any extra fields
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'user'
    });

    const token = signAuthToken(user);
    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());
    const csrfToken = issueCsrfToken(res);

    return res.status(201).json({
      user: sanitizeUserResponse(user),
      csrfToken
    });
  } catch (err) {
    return next(err);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    const reqCtx = extractRequestContext(req);

    if (!isValidEmail(email) || typeof password !== 'string' || password.length === 0) {
      await appendAuditLog({
        actorId: null,
        action: 'LOGIN_DENIED',
        result: 'DENIED',
        metadata: {
          ...reqCtx,
          attemptedEmail: normalizeEmail(email),
          reason: 'Malformed login credentials'
        }
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const normalizedEmail = normalizeEmail(email);
    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

    const hashToCompare = user ? user.passwordHash : DUMMY_BCRYPT_HASH;
    const isMatch = await bcrypt.compare(password, hashToCompare);

    if (!user || !isMatch) {
      await appendAuditLog({
        actorId: user ? user._id : null,
        action: 'LOGIN_DENIED',
        result: 'DENIED',
        metadata: {
          ...reqCtx,
          attemptedEmail: normalizedEmail,
          reason: 'Invalid email or password'
        }
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signAuthToken(user);
    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());
    const csrfToken = issueCsrfToken(res);

    await appendAuditLog({
      actorId: user._id,
      action: 'LOGIN',
      result: 'SUCCESS',
      metadata: {
        ...reqCtx,
        email: user.email
      }
    });

    return res.status(200).json({
      user: sanitizeUserResponse(user),
      csrfToken
    });
  } catch (err) {
    return next(err);
  }
}

export async function logout(req, res, next) {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (token) {
      try {
        const decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
        if (decoded?.sub) {
          const user = await User.findById(decoded.sub).lean();
          if (user) {
            await appendAuditLog({
              actorId: user._id,
              action: 'LOGOUT',
              result: 'SUCCESS',
              metadata: {
                ...extractRequestContext(req),
                email: user.email
              }
            });
          }
        }
      } catch {
        // Session already expired or invalid; still clear cookies cleanly
      }
    }

    const authCookieOpts = getAuthCookieOptions();
    delete authCookieOpts.maxAge;
    res.clearCookie(AUTH_COOKIE_NAME, authCookieOpts);

    const csrfCookieOpts = getCsrfCookieOptions();
    delete csrfCookieOpts.maxAge;
    res.clearCookie(CSRF_COOKIE_NAME, csrfCookieOpts);

    return res.status(200).json({ message: 'Logged out successfully.' });
  } catch (err) {
    return next(err);
  }
}

export async function me(req, res) {
  const csrfToken = issueCsrfToken(res);
  return res.status(200).json({
    user: sanitizeUserResponse(req.user),
    csrfToken
  });
}

export async function getCsrfToken(_req, res) {
  const csrfToken = issueCsrfToken(res);
  return res.status(200).json({ csrfToken });
}
