import { Router } from 'express';
import { getMyDocumentAuditLogs } from '../controllers/auditController.js';
import { requireAuth } from '../middleware/auth.js';

export function createAuditRouter() {
  const router = Router();
  router.use(requireAuth);
  router.get('/my-documents', getMyDocumentAuditLogs);
  return router;
}
