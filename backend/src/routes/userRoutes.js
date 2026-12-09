import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { searchUsersByEmail } from '../controllers/userController.js';

export function createUserRouter() {
  const router = Router();
  router.get('/search', requireAuth, searchUsersByEmail);
  return router;
}
