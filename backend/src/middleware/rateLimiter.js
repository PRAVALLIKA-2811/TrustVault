import rateLimit from 'express-rate-limit';

/**
 * Creates rate-limiter middlewares scoped to an Express app instance.
 * Creating limiters per app instance keeps automated test suites isolated
 * while enforcing strict brute-force and abuse limits in production.
 */
export function createRateLimiters(overrides = {}) {
  const loginMax = overrides.loginMax ?? 10;
  const registerMax = overrides.registerMax ?? 10;
  const uploadMax = overrides.uploadMax ?? 20;
  const apiMax = overrides.apiMax ?? 300;

  const loginRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: loginMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Please try again later.' }
  });

  const registerRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: registerMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many registration attempts. Please try again later.' }
  });

  const uploadRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: uploadMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Upload rate limit exceeded. Please wait before uploading more documents.' }
  });

  const apiRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: apiMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' }
  });

  return {
    loginRateLimiter,
    registerRateLimiter,
    uploadRateLimiter,
    apiRateLimiter
  };
}
