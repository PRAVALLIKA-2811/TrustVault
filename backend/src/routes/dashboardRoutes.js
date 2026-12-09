import { Router } from 'express';
import { getDashboardStats } from '../controllers/dashboardController.js';
import { requireAuth } from '../middleware/auth.js';

export function createDashboardRouter() {
  const router = Router();
  router.use(requireAuth);
  router.get('/stats', getDashboardStats);
  return router;
}
