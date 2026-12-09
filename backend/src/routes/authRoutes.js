import { Router } from 'express';
import {
  getCsrfToken,
  login,
  logout,
  me,
  register
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';

export function createAuthRouter({ loginRateLimiter, registerRateLimiter }) {
  const router = Router();

  router.get('/csrf-token', getCsrfToken);
  router.post('/register', registerRateLimiter, register);
  router.post('/login', loginRateLimiter, login);
  router.post('/logout', logout);
  router.get('/me', requireAuth, me);

  return router;
}
