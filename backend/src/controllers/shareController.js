import { Share } from '../models/Share.js';
import { User } from '../models/User.js';
import { appendAuditLog } from '../services/auditService.js';
import { authorizeDocumentAccess } from '../services/authorizationService.js';
import {
  extractRequestContext,
  isValidEmail,
  isValidObjectId,
  normalizeEmail
} from '../utils/sanitize.js';

/**
 * Grants VIEW or DOWNLOAD permission to a specific registered user.
 * Enforces owner-only authorization and server-side recipient verification.
 */
export async function shareDocument(req, res, next) {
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
          attemptedAction: 'SHARE',
          requestedId: req.params.id,
          reason: authz.reason
        }
      });
      return res.status(authz.status).json({ error: authz.reason });
    }

    const { recipientId, recipientEmail, permission } = req.body || {};
    if (!['VIEW', 'DOWNLOAD'].includes(permission)) {
      return res.status(400).json({ error: 'Permission must be either VIEW or DOWNLOAD.' });
    }

    let recipient = null;
    if (recipientId !== undefined && recipientId !== null && recipientId !== '') {
      if (!isValidObjectId(String(recipientId))) {
        return res.status(400).json({ error: 'Invalid recipient user identifier.' });
      }
      recipient = await User.findById(recipientId).select('_id name email').lean();
    } else if (isValidEmail(recipientEmail)) {
      recipient = await User.findOne({ email: normalizeEmail(recipientEmail) })
        .select('_id name email')
        .lean();
    } else {
      return res.status(400).json({ error: 'A valid recipient email or user ID is required.' });
    }

    if (!recipient) {
      return res.status(404).json({ error: 'Recipient user account not found.' });
    }

    if (recipient._id.toString() === req.user._id.toString()) {
      return res.status(400).json({ error: 'You already own this document and cannot share it with yourself.' });
    }

    const existingActive = await Share.findOne({
      documentId: authz.document._id,
      recipientId: recipient._id,
      status: 'ACTIVE'
    }).lean();

    if (existingActive) {
      return res.status(409).json({
        error: `This document is already actively shared with ${recipient.email} (${existingActive.permission}). Revoke the existing share first to change permissions.`
      });
    }

    let share;
    try {
      share = await Share.create({
        documentId: authz.document._id,
        ownerId: authz.document.ownerId, // Always derived from verified document owner, never req.body
        recipientId: recipient._id,
        permission,
        status: 'ACTIVE'
      });
    } catch (err) {
      // Partial unique index guards against concurrent duplicate share races
      if (err?.code === 11000) {
        return res.status(409).json({
          error: `This document is already actively shared with ${recipient.email}.`
        });
      }
      throw err;
    }

    await appendAuditLog({
      actorId: req.user._id,
      action: 'SHARE',
      result: 'SUCCESS',
      documentId: authz.document._id,
      targetUserId: recipient._id,
      metadata: {
        ...extractRequestContext(req),
        permission,
        recipientEmail: recipient.email,
        shareId: share._id.toString()
      }
    });

    return res.status(201).json({
      share: {
        ...share.toJSON(),
        recipient
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function listDocumentShares(req, res, next) {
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
          attemptedAction: 'LIST_SHARES',
          requestedId: req.params.id,
          reason: authz.reason
        }
      });
      return res.status(authz.status).json({ error: authz.reason });
    }

    const shares = await Share.find({ documentId: authz.document._id })
      .populate('recipientId', '_id name email')
      .sort({ status: 1, createdAt: -1 })
      .lean();

    const formatted = shares.map((s) => ({
      _id: s._id,
      documentId: s.documentId,
      permission: s.permission,
      status: s.status,
      createdAt: s.createdAt,
      revokedAt: s.revokedAt,
      recipient: s.recipientId
    }));

    return res.status(200).json({ shares: formatted });
  } catch (err) {
    return next(err);
  }
}

/**
 * Atomically revokes an active share. Future access checks read live DB state
 * and fail immediately on the next request.
 */
export async function revokeShare(req, res, next) {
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
          attemptedAction: 'REVOKE',
          requestedId: req.params.id,
          reason: authz.reason
        }
      });
      return res.status(authz.status).json({ error: authz.reason });
    }

    const { shareId } = req.params;
    if (!isValidObjectId(shareId)) {
      return res.status(400).json({ error: 'Invalid share identifier.' });
    }

    // Atomic transition from ACTIVE -> REVOKED prevents double-revocation races
    const revokedShare = await Share.findOneAndUpdate(
      {
        _id: shareId,
        documentId: authz.document._id,
        ownerId: req.user._id,
        status: 'ACTIVE'
      },
      {
        $set: {
          status: 'REVOKED',
          revokedAt: new Date()
        }
      },
      { new: true }
    ).lean();

    if (!revokedShare) {
      const existing = await Share.findOne({
        _id: shareId,
        documentId: authz.document._id
      }).lean();
      if (!existing) {
        return res.status(404).json({ error: 'Share record not found.' });
      }
      return res.status(409).json({ error: 'This share has already been revoked.' });
    }

    await appendAuditLog({
      actorId: req.user._id,
      action: 'REVOKE',
      result: 'SUCCESS',
      documentId: authz.document._id,
      targetUserId: revokedShare.recipientId,
      metadata: {
        ...extractRequestContext(req),
        shareId: revokedShare._id.toString(),
        previousPermission: revokedShare.permission
      }
    });

    return res.status(200).json({
      message: 'Access revoked immediately.',
      share: revokedShare
    });
  } catch (err) {
    return next(err);
  }
}
