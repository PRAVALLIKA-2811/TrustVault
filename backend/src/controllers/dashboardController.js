import { AuditLog } from '../models/AuditLog.js';
import { Document } from '../models/Document.js';
import { Share } from '../models/Share.js';

export async function getDashboardStats(req, res, next) {
  try {
    const ownedDocs = await Document.find({ ownerId: req.user._id })
      .select('_id originalName size')
      .lean();
    const ownedDocIds = ownedDocs.map((d) => d._id);
    const totalStorageBytes = ownedDocs.reduce((sum, d) => sum + (d.size || 0), 0);

    const [sharedByMeCount, sharedWithMeCount, recentActivity] = await Promise.all([
      Share.countDocuments({ ownerId: req.user._id, status: 'ACTIVE' }),
      Share.countDocuments({ recipientId: req.user._id, status: 'ACTIVE' }),
      AuditLog.find({
        $or: [
          { documentId: { $in: ownedDocIds } },
          { actorId: req.user._id }
        ]
      })
        .populate('actorId', '_id name email')
        .populate('targetUserId', '_id name email')
        .populate('documentId', '_id originalName')
        .sort({ sequence: -1 })
        .limit(10)
        .lean()
    ]);

    const formattedActivity = recentActivity.map((entry) => ({
      ...entry,
      documentName: entry.documentId?.originalName || entry.metadata?.originalName || null
    }));

    return res.status(200).json({
      stats: {
        totalUploads: ownedDocs.length,
        sharedDocuments: sharedByMeCount,
        receivedDocuments: sharedWithMeCount,
        totalStorageBytes
      },
      recentActivity: formattedActivity
    });
  } catch (err) {
    return next(err);
  }
}
