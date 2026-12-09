import crypto from 'crypto';
import { AuditLog } from '../models/AuditLog.js';

export const GENESIS_HASH = '0'.repeat(64);

// In-process async mutex queue to serialize audit chain appends without race conditions.
let appendQueue = Promise.resolve();

/**
 * Recursively canonicalizes a value into deterministic JSON-compatible structures
 * with sorted object keys so SHA-256 hashing is 100% reproducible across reads.
 */
function canonicalizeValue(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (typeof value === 'object') {
    // Handle Mongoose ObjectId or objects with toHexString
    if (typeof value.toHexString === 'function') {
      return value.toHexString();
    }
    const sorted = {};
    const keys = Object.keys(value).sort();
    for (const key of keys) {
      if (value[key] !== undefined) {
        sorted[key] = canonicalizeValue(value[key]);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Computes the deterministic SHA-256 hash of an audit entry bound to previousHash.
 */
export function computeAuditEntryHash({
  sequence,
  actorId,
  action,
  result,
  documentId,
  targetUserId,
  timestamp,
  metadata,
  previousHash
}) {
  const canonicalPayload = canonicalizeValue({
    sequence: Number(sequence),
    actorId: actorId ? String(actorId) : null,
    action: String(action),
    result: String(result),
    documentId: documentId ? String(documentId) : null,
    targetUserId: targetUserId ? String(targetUserId) : null,
    timestamp: timestamp instanceof Date ? timestamp.toISOString() : new Date(timestamp).toISOString(),
    metadata: metadata || {},
    previousHash: String(previousHash)
  });

  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalPayload), 'utf8')
    .digest('hex');
}

function normalizeMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') {
    return {};
  }
  // Round-trip through JSON so stored MongoDB fields match read-back types identically
  return JSON.parse(JSON.stringify(metadata));
}

/**
 * Appends a single immutable, hash-chained audit entry.
 * Uses an in-process serialization queue plus optimistic duplicate-sequence retry
 * so concurrent writes across requests or instances preserve a gap-free hash chain.
 */
export function appendAuditLog({
  actorId = null,
  action,
  result = 'SUCCESS',
  documentId = null,
  targetUserId = null,
  metadata = {}
}) {
  const task = appendQueue.then(async () => {
    const cleanMetadata = normalizeMetadata(metadata);
    const maxRetries = 10;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const latest = await AuditLog.findOne().sort({ sequence: -1 }).lean();
      const sequence = latest ? latest.sequence + 1 : 1;
      const previousHash = latest ? latest.entryHash : GENESIS_HASH;
      const timestamp = new Date();

      const entryHash = computeAuditEntryHash({
        sequence,
        actorId,
        action,
        result,
        documentId,
        targetUserId,
        timestamp,
        metadata: cleanMetadata,
        previousHash
      });

      try {
        const created = await AuditLog.create({
          sequence,
          actorId,
          action,
          result,
          documentId,
          targetUserId,
          timestamp,
          metadata: cleanMetadata,
          previousHash,
          entryHash
        });
        return created;
      } catch (err) {
        // Retry if another concurrent process claimed this sequence number
        if (err && err.code === 11000 && attempt < maxRetries - 1) {
          continue;
        }
        throw err;
      }
    }

    throw new Error('Failed to append audit log after maximum concurrency retries.');
  });

  // Keep the queue alive even if an individual append fails
  appendQueue = task.catch(() => {});
  return task;
}

/**
 * Verifies the entire AuditLog hash chain from genesis to tip.
 * Detects altered fields, deleted/missing entries, inserted entries, or reordered sequences.
 */
export async function verifyAuditChain() {
  const entries = await AuditLog.find().sort({ sequence: 1 }).lean();
  const verifiedAt = new Date().toISOString();

  if (entries.length === 0) {
    return {
      valid: true,
      totalEntries: 0,
      verifiedCount: 0,
      lastSequence: 0,
      lastHash: GENESIS_HASH,
      verifiedAt
    };
  }

  let expectedSequence = 1;
  let expectedPreviousHash = GENESIS_HASH;
  let verifiedCount = 0;

  for (const entry of entries) {
    if (entry.sequence !== expectedSequence) {
      return {
        valid: false,
        totalEntries: entries.length,
        verifiedCount,
        brokenAtSequence: entry.sequence,
        expectedSequence,
        reason: `Sequence discontinuity detected: expected ${expectedSequence} but found ${entry.sequence}.`,
        verifiedAt
      };
    }

    if (entry.previousHash !== expectedPreviousHash) {
      return {
        valid: false,
        totalEntries: entries.length,
        verifiedCount,
        brokenAtSequence: entry.sequence,
        reason: `Hash chain link broken at sequence ${entry.sequence}: previousHash mismatch.`,
        verifiedAt
      };
    }

    const recomputedHash = computeAuditEntryHash({
      sequence: entry.sequence,
      actorId: entry.actorId,
      action: entry.action,
      result: entry.result,
      documentId: entry.documentId,
      targetUserId: entry.targetUserId,
      timestamp: entry.timestamp,
      metadata: entry.metadata,
      previousHash: entry.previousHash
    });

    if (entry.entryHash !== recomputedHash) {
      return {
        valid: false,
        totalEntries: entries.length,
        verifiedCount,
        brokenAtSequence: entry.sequence,
        reason: `Tampered audit entry detected at sequence ${entry.sequence}: SHA-256 hash mismatch.`,
        verifiedAt
      };
    }

    verifiedCount++;
    expectedSequence++;
    expectedPreviousHash = entry.entryHash;
  }

  const last = entries[entries.length - 1];
  return {
    valid: true,
    totalEntries: entries.length,
    verifiedCount,
    lastSequence: last.sequence,
    lastHash: last.entryHash,
    verifiedAt
  };
}
