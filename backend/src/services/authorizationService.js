import { Document } from '../models/Document.js';
import { Share } from '../models/Share.js';
import { isValidObjectId } from '../utils/sanitize.js';

/**
 * Centralized, zero-trust document authorization service.
 *
 * SECURITY DESIGN:
 * - Queries live ownership and Share status directly from MongoDB on EVERY request.
 * - Never relies on JWT permission claims, cached authorization, or client-supplied owner/recipient IDs.
 * - Immediately reflects permission revocations (status: 'REVOKED') on the next request.
 */
export async function authorizeDocumentAccess({ userId, documentId, action }) {
  if (!isValidObjectId(documentId)) {
    return {
      authorized: false,
      status: 400,
      reason: 'Invalid document identifier.'
    };
  }

  const document = await Document.findById(documentId).lean();
  if (!document) {
    return {
      authorized: false,
      status: 404,
      reason: 'Document not found.'
    };
  }

  const isOwner = document.ownerId.toString() === userId.toString();
  if (isOwner) {
    return {
      authorized: true,
      document,
      isOwner: true,
      permission: 'OWNER'
    };
  }

  // Only the document owner can share, view share list, revoke shares, or delete the document
  if (action === 'MANAGE') {
    return {
      authorized: false,
      status: 403,
      document,
      reason: 'Only the document owner can manage sharing or delete this document.'
    };
  }

  // Check for an ACTIVE share record for this exact recipient and document
  const share = await Share.findOne({
    documentId: document._id,
    recipientId: userId,
    status: 'ACTIVE'
  }).lean();

  if (!share) {
    return {
      authorized: false,
      status: 403,
      document,
      reason: 'You do not have permission to access this document.'
    };
  }

  if (action === 'DOWNLOAD' && share.permission !== 'DOWNLOAD') {
    return {
      authorized: false,
      status: 403,
      document,
      share,
      reason: 'Your VIEW permission does not allow downloading this document.'
    };
  }

  return {
    authorized: true,
    document,
    share,
    isOwner: false,
    permission: share.permission
  };
}
