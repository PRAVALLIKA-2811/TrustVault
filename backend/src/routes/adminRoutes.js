import { Router } from 'express';
import {
  getAdminAuditLogs,
  getAdminUsersAndStats,
  verifyAdminAuditChain
} from '../controllers/adminController.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';

export function createAdminRouter() {
  const router = Router();
  router.use(requireAuth, requireAdmin);

  router.get('/audit', getAdminAuditLogs);
  router.post('/audit/verify', verifyAdminAuditChain);
  router.get('/users', getAdminUsersAndStats);

  return router;
}
