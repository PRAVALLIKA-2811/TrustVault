import { Router } from 'express';
import multer from 'multer';
import { config } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  deleteDocument,
  downloadDocument,
  getDocumentMetadata,
  getOwnedDocuments,
  getSharedDocuments,
  uploadDocument,
  viewDocument
} from '../controllers/documentController.js';
import {
  listDocumentShares,
  revokeShare,
  shareDocument
} from '../controllers/shareController.js';
import { requireAuth } from '../middleware/auth.js';

export function createDocumentRouter({ uploadRateLimiter }) {
  const router = Router();

  // Store uploads in memory briefly for strict magic-byte and ZIP inspection
  // before persisting exclusively to private non-public storage.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxFileSize,
      files: 1
    }
  });

  const uploadMiddleware = (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) return next(err);
      return next(new AppError(400, 'Malformed multipart file upload.', 'INVALID_MULTIPART'));
    });
  };

  router.use(requireAuth);

  router.post('/upload', uploadRateLimiter, uploadMiddleware, uploadDocument);
  router.get('/owned', getOwnedDocuments);
  router.get('/shared', getSharedDocuments);

  router.get('/:id', getDocumentMetadata);
  router.get('/:id/view', viewDocument);
  router.get('/:id/download', downloadDocument);
  router.delete('/:id', deleteDocument);

  router.post('/:id/share', shareDocument);
  router.get('/:id/shares', listDocumentShares);
  router.delete('/:id/shares/:shareId', revokeShare);

  return router;
}
