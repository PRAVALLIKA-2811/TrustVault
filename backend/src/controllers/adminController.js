import { AuditLog } from '../models/AuditLog.js';
import { Document } from '../models/Document.js';
import { Share } from '../models/Share.js';
import { User } from '../models/User.js';
import { appendAuditLog, verifyAuditChain } from '../services/auditService.js';
import { extractRequestContext, isValidObjectId } from '../utils/sanitize.js';

export async function getAdminAuditLogs(req, res, next) {
  try {
    const actionFilter = typeof req.query.action === 'string' && req.query.action !== 'ALL'
      ? req.query.action
      : null;
    const resultFilter = ['SUCCESS', 'DENIED'].includes(req.query.result) ? req.query.result : null;
    const actorId = req.query.actorId;
    const documentId = req.query.documentId;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const page = Math.max(Number(req.query.page) || 1, 1);

    const query = {};
    if (actionFilter) query.action = actionFilter;
    if (resultFilter) query.result = resultFilter;
    if (actorId && isValidObjectId(String(actorId))) query.actorId = actorId;
    if (documentId && isValidObjectId(String(documentId))) query.documentId = documentId;

    const [logs, total] = await Promise.all([
      AuditLog.find(query)
        .populate('actorId', '_id name email role')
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
      documentName: entry.documentId?.originalName || entry.metadata?.originalName || null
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

export async function verifyAdminAuditChain(req, res, next) {
  try {
    const verification = await verifyAuditChain();

    await appendAuditLog({
      actorId: req.user._id,
      action: 'AUDIT_VERIFY',
      result: verification.valid ? 'SUCCESS' : 'DENIED',
      metadata: {
        ...extractRequestContext(req),
        valid: verification.valid,
        verifiedCount: verification.verifiedCount,
        totalEntries: verification.totalEntries,
        brokenAtSequence: verification.brokenAtSequence || null
      }
    });

    return res.status(200).json({ verification });
  } catch (err) {
    return next(err);
  }
}

export async function getAdminUsersAndStats(_req, res, next) {
  try {
    const [users, docCounts, shareCounts, totalDocuments, totalActiveShares, totalAuditLogs] =
      await Promise.all([
        User.find().select('_id name email role createdAt').sort({ createdAt: -1 }).lean(),
        Document.aggregate([{ $group: { _id: '$ownerId', count: { $sum: 1 }, totalBytes: { $sum: '$size' } } }]),
        Share.aggregate([
          { $match: { status: 'ACTIVE' } },
          { $group: { _id: '$ownerId', count: { $sum: 1 } } }
        ]),
        Document.countDocuments(),
        Share.countDocuments({ status: 'ACTIVE' }),
        AuditLog.countDocuments()
      ]);

    const docMap = new Map(docCounts.map((d) => [d._id.toString(), d]));
    const shareMap = new Map(shareCounts.map((s) => [s._id.toString(), s.count]));

    const enrichedUsers = users.map((u) => {
      const docStat = docMap.get(u._id.toString());
      return {
        ...u,
        documentCount: docStat?.count || 0,
        storageBytes: docStat?.totalBytes || 0,
        activeSharesCreated: shareMap.get(u._id.toString()) || 0
      };
    });

    return res.status(200).json({
      users: enrichedUsers,
      stats: {
        totalUsers: users.length,
        totalDocuments,
        totalActiveShares,
        totalAuditLogs
      }
    });
  } catch (err) {
    return next(err);
  }
}
