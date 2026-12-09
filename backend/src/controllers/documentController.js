import crypto from 'crypto';
import { config } from '../config/env.js';
import { Document } from '../models/Document.js';
import { Share } from '../models/Share.js';
import { User } from '../models/User.js';
import { appendAuditLog } from '../services/auditService.js';
import { authorizeDocumentAccess } from '../services/authorizationService.js';
import { validateUploadedFile } from '../services/fileValidationService.js';
import {
  deletePrivateFile,
  generateStorageKey,
  openPrivateFileStream,
  storePrivateFile
} from '../services/storageService.js';
import { escapeRegex, extractRequestContext } from '../utils/sanitize.js';

function sanitizeDownloadFilename(filename) {
  return filename.replace(/["\\\r\n]/g, '_');
}

export async function uploadDocument(req, res, next) {
  try {
    const validation = validateUploadedFile(req.file, config.maxFileSize);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }

    const storageKey = generateStorageKey();
    const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');

    const { storageProvider, storageResourceType } = await storePrivateFile({
      buffer: req.file.buffer,
      storageKey,
      resourceType: validation.resourceType
    });

    const doc = await Document.create({
      ownerId: req.user._id,
      originalName: validation.safeName,
      storageKey,
      storageProvider,
      storageResourceType,
      mimeType: validation.mimeType,
      size: req.file.buffer.length,
      sha256
    });

    await appendAuditLog({
      actorId: req.user._id,
      action: 'UPLOAD',
      result: 'SUCCESS',
      documentId: doc._id,
      metadata: {
        ...extractRequestContext(req),
        originalName: doc.originalName,
        mimeType: doc.mimeType,
        size: doc.size,
        sha256: doc.sha256
      }
    });

    return res.status(201).json({
      document: doc.toJSON()
    });
  } catch (err) {
    return next(err);
  }
}

export async function getOwnedDocuments(req, res, next) {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const mimeFilter = typeof req.query.mimeType === 'string' ? req.query.mimeType.trim() : '';
    const sortBy = ['createdAt', 'originalName', 'size'].includes(req.query.sortBy)
      ? req.query.sortBy
      : 'createdAt';
    const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;

    const filter = { ownerId: req.user._id };
    if (search) {
      filter.originalName = new RegExp(escapeRegex(search.slice(0, 100)), 'i');
    }
    if (mimeFilter && mimeFilter !== 'ALL') {
      if (mimeFilter === 'IMAGE') {
        filter.mimeType = /^image\//;
      } else {
        filter.mimeType = mimeFilter;
      }
    }

    const docs = await Document.find(filter)
      .select('-storageKey -storageProvider -storageResourceType -__v')
      .sort({ [sortBy]: sortOrder })
      .lean();

    const docIds = docs.map((d) => d._id);
    const activeShareCounts = await Share.aggregate([
      { $match: { documentId: { $in: docIds }, status: 'ACTIVE' } },
      { $group: { _id: '$documentId', count: { $sum: 1 } } }
    ]);

    const countMap = new Map(activeShareCounts.map((item) => [item._id.toString(), item.count]));

    const documents = docs.map((doc) => ({
      ...doc,
      permission: 'OWNER',
      activeShareCount: countMap.get(doc._id.toString()) || 0
    }));

    return res.status(200).json({ documents });
  } catch (err) {
    return next(err);
  }
}

export async function getSharedDocuments(req, res, next) {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const permissionFilter = ['VIEW', 'DOWNLOAD'].includes(req.query.permission)
      ? req.query.permission
      : null;
    const sortBy = ['sharedAt', 'originalName', 'size'].includes(req.query.sortBy)
      ? req.query.sortBy
      : 'sharedAt';
    const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;

    const shareQuery = {
      recipientId: req.user._id,
      status: 'ACTIVE'
    };
    if (permissionFilter) {
      shareQuery.permission = permissionFilter;
    }

    const shares = await Share.find(shareQuery)
      .populate({
        path: 'documentId',
        select: '_id ownerId originalName mimeType size sha256 createdAt updatedAt'
      })
      .populate({
        path: 'ownerId',
        select: '_id name email'
      })
      .lean();

    let documents = shares
      .filter((s) => s.documentId && s.ownerId)
      .map((s) => ({
        _id: s.documentId._id,
        shareId: s._id,
        originalName: s.documentId.originalName,
        mimeType: s.documentId.mimeType,
        size: s.documentId.size,
        sha256: s.documentId.sha256,
        createdAt: s.documentId.createdAt,
        sharedAt: s.createdAt,
        permission: s.permission,
        owner: {
          _id: s.ownerId._id,
          name: s.ownerId.name,
          email: s.ownerId.email
        }
      }));

    if (search) {
      documents = documents.filter(
        (d) =>
          d.originalName.toLowerCase().includes(search) ||
          d.owner.name.toLowerCase().includes(search) ||
          d.owner.email.toLowerCase().includes(search)
      );
    }

    documents.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'originalName') {
        cmp = a.originalName.localeCompare(b.originalName);
      } else if (sortBy === 'size') {
        cmp = a.size - b.size;
      } else {
        cmp = new Date(a.sharedAt).getTime() - new Date(b.sharedAt).getTime();
      }
      return cmp * sortOrder;
    });

    return res.status(200).json({ documents });
  } catch (err) {
    return next(err);
  }
}

export async function getDocumentMetadata(req, res, next) {
  try {
    const authz = await authorizeDocumentAccess({
      userId: req.user._id,
      documentId: req.params.id,
      action: 'METADATA'
    });

    if (!authz.authorized) {
      await appendAuditLog({
        actorId: req.user._id,
        action: 'ACCESS_DENIED',
        result: 'DENIED',
        documentId: authz.document?._id || null,
        metadata: {
          ...extractRequestContext(req),
          attemptedAction: 'METADATA',
          requestedId: req.params.id,
          reason: authz.reason
        }
      });
      return res.status(authz.status).json({ error: authz.reason });
    }

    const owner = await User.findById(authz.document.ownerId).select('_id name email').lean();

    return res.status(200).json({
      document: {
        _id: authz.document._id,
        originalName: authz.document.originalName,
        mimeType: authz.document.mimeType,
        size: authz.document.size,
        sha256: authz.document.sha256,
        createdAt: authz.document.createdAt,
        updatedAt: authz.document.updatedAt,
        owner,
        permission: authz.permission,
        isOwner: authz.isOwner
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function streamAuthorizedDocument(req, res, next, action) {
  try {
    const authz = await authorizeDocumentAccess({
      userId: req.user._id,
      documentId: req.params.id,
      action
    });

    if (!authz.authorized) {
      await appendAuditLog({
        actorId: req.user._id,
        action: 'ACCESS_DENIED',
        result: 'DENIED',
        documentId: authz.document?._id || null,
        metadata: {
          ...extractRequestContext(req),
          attemptedAction: action,
          requestedId: req.params.id,
          reason: authz.reason
        }
      });
      return res.status(authz.status).json({ error: authz.reason });
    }

    const doc = authz.document;
    const stream = await openPrivateFileStream({
      storageKey: doc.storageKey,
      storageProvider: doc.storageProvider,
      storageResourceType: doc.storageResourceType
    });

    // Record exactly one audit event per successful view/download before streaming bytes
    await appendAuditLog({
      actorId: req.user._id,
      action,
      result: 'SUCCESS',
      documentId: doc._id,
      metadata: {
        ...extractRequestContext(req),
        permission: authz.permission,
        originalName: doc.originalName
      }
    });

    const disposition = action === 'DOWNLOAD' ? 'attachment' : 'inline';
    const safeName = sanitizeDownloadFilename(doc.originalName);

    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Length', String(doc.size));
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

    stream.on('error', (streamErr) => {
      if (!res.headersSent) {
        next(streamErr);
      } else {
        res.destroy(streamErr);
      }
    });

    return stream.pipe(res);
  } catch (err) {
    return next(err);
  }
}

export function viewDocument(req, res, next) {
  return streamAuthorizedDocument(req, res, next, 'VIEW');
}

export function downloadDocument(req, res, next) {
  return streamAuthorizedDocument(req, res, next, 'DOWNLOAD');
}

export async function deleteDocument(req, res, next) {
  try {
    const authz = await authorizeDocumentAccess({
      userId: req.user._id,
      documentId: req.params.id,
      action: 'MANAGE'
    });

    if (!authz.authorized) {
      await appendAuditLog({
        actorId: req.user._id,
        action: 'ACCESS_DENIED',
        result: 'DENIED',
        documentId: authz.document?._id || null,
        metadata: {
          ...extractRequestContext(req),
          attemptedAction: 'DELETE',
          requestedId: req.params.id,
          reason: authz.reason
        }
      });
      return res.status(authz.status).json({ error: authz.reason });
    }

    const doc = authz.document;
    await deletePrivateFile({
      storageKey: doc.storageKey,
      storageProvider: doc.storageProvider,
      storageResourceType: doc.storageResourceType
    });

    await Share.deleteMany({ documentId: doc._id });
    await Document.deleteOne({ _id: doc._id });

    await appendAuditLog({
      actorId: req.user._id,
      action: 'DELETE',
      result: 'SUCCESS',
      documentId: doc._id,
      metadata: {
        ...extractRequestContext(req),
        originalName: doc.originalName
      }
    });

    return res.status(200).json({ message: 'Document permanently deleted.' });
  } catch (err) {
    return next(err);
  }
}
