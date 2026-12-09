import { AuditLog } from '../models/AuditLog.js';
import { Document } from '../models/Document.js';
import { isValidObjectId } from '../utils/sanitize.js';

/**
 * Returns tamper-evident audit logs for documents owned by the authenticated user
 * (including historical logs for documents they uploaded and later deleted)
 * as well as their own authentication events. Never exposes other owners' document logs.
 */
export async function getMyDocumentAuditLogs(req, res, next) {
  try {
    const ownedDocs = await Document.find({ ownerId: req.user._id })
      .select('_id originalName')
      .lean();
    const ownedDocIds = ownedDocs.map((d) => d._id);

    // Also include documents the user originally uploaded and later deleted
    const deletedUploads = await AuditLog.find({
      actorId: req.user._id,
      action: 'UPLOAD',
      documentId: { $ne: null }
    })
      .select('documentId metadata.originalName')
      .lean();

    const allOwnedDocIdsMap = new Map();
    for (const d of ownedDocs) {
      allOwnedDocIdsMap.set(d._id.toString(), d.originalName);
    }
    for (const u of deletedUploads) {
      if (u.documentId && !allOwnedDocIdsMap.has(u.documentId.toString())) {
        allOwnedDocIdsMap.set(
          u.documentId.toString(),
          u.metadata?.originalName || 'Deleted Document'
        );
      }
    }

    const requestedDocId = req.query.documentId;
    if (requestedDocId) {
      if (!isValidObjectId(String(requestedDocId))) {
        return res.status(400).json({ error: 'Invalid documentId filter.' });
      }
      if (!allOwnedDocIdsMap.has(String(requestedDocId))) {
        return res.status(403).json({
          error: 'Access denied: you can only inspect audit logs for documents you own.'
        });
      }
    }

    const ownedDocObjectIds = Array.from(allOwnedDocIdsMap.keys());
    const actionFilter = typeof req.query.action === 'string' && req.query.action !== 'ALL'
      ? req.query.action
      : null;
    const resultFilter = ['SUCCESS', 'DENIED'].includes(req.query.result) ? req.query.result : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const page = Math.max(Number(req.query.page) || 1, 1);

    const query = requestedDocId
      ? { documentId: requestedDocId }
      : {
          $or: [
            { documentId: { $in: ownedDocObjectIds } },
            {
              actorId: req.user._id,
              action: { $in: ['LOGIN', 'LOGIN_DENIED', 'LOGOUT'] }
            }
          ]
        };

    if (actionFilter) {
      query.action = actionFilter;
    }
    if (resultFilter) {
      query.result = resultFilter;
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(query)
        .populate('actorId', '_id name email')
        .populate('targetUserId', '_id name email')
        .populate('documentId', '_id originalName')
        .sort({ sequence: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(query)
    ]);

    const enriched = logs.map((entry) => ({
      ...entry,
      documentName:
        entry.documentId?.originalName ||
        entry.metadata?.originalName ||
        (entry.documentId ? allOwnedDocIdsMap.get(entry.documentId.toString()) : null) ||
        null
    }));

    return res.status(200).json({
      logs: enriched,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit) || 1
      }
    });
  } catch (err) {
    return next(err);
  }
}
