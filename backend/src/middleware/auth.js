import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { User } from '../models/User.js';
import { appendAuditLog } from '../services/auditService.js';
import { extractRequestContext } from '../utils/sanitize.js';

export const AUTH_COOKIE_NAME = 'trustvault_token';

export function getAuthCookieOptions() {
  const secure = config.isProd || config.isVercel;
  return {
    httpOnly: true,
    secure,
    // Cross-origin Vercel frontend -> Render backend requires SameSite=None + Secure + Partitioned (CHIPS);
    // in local HTTP development, SameSite=Lax allows localhost:5173 -> localhost:5000.
    sameSite: secure ? 'none' : 'lax',
    ...(secure ? { partitioned: true } : {}),
    path: '/',
    maxAge: 4 * 60 * 60 * 1000
  };
}

export function signAuthToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role
    },
    config.jwtSecret,
    {
      algorithm: 'HS256',
      expiresIn: config.jwtExpiresIn
    }
  );
}

/**
 * Verifies the JWT stored in the HttpOnly cookie and loads the authoritative
 * user record from MongoDB so deleted accounts or role changes take effect immediately.
 */
export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      return res.status(401).json({ error: 'Invalid or expired authentication session.' });
    }

    if (!decoded?.sub) {
      return res.status(401).json({ error: 'Invalid authentication token payload.' });
    }

    const user = await User.findById(decoded.sub).lean();
    if (!user) {
      return res.status(401).json({ error: 'Authenticated user account no longer exists.' });
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Enforces server-side admin role authorization. Never trusts JWT claims alone—
 * relies on the authoritative user record loaded from MongoDB by requireAuth.
 */
export async function requireAdmin(req, res, next) {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (req.user.role !== 'admin') {
      await appendAuditLog({
        actorId: req.user._id,
        action: 'ADMIN_ACCESS_DENIED',
        result: 'DENIED',
        metadata: {
          ...extractRequestContext(req),
          path: req.originalUrl,
          method: req.method,
          reason: 'Non-admin user attempted admin endpoint access'
        }
      });
      return res.status(403).json({ error: 'Administrator privileges required.' });
    }
    return next();
  } catch (err) {
    return next(err);
  }
}
