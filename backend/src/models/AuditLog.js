import mongoose from 'mongoose';

export const AUDIT_ACTIONS = [
  'LOGIN',
  'LOGIN_DENIED',
  'LOGOUT',
  'UPLOAD',
  'SHARE',
  'REVOKE',
  'VIEW',
  'DOWNLOAD',
  'DELETE',
  'ACCESS_DENIED',
  'ADMIN_ACCESS_DENIED',
  'AUDIT_VERIFY'
];

const auditLogSchema = new mongoose.Schema(
  {
    // Strict monotonic sequence ensures deterministic ordering for hash-chain verification
    sequence: {
      type: Number,
      required: true,
      unique: true,
      min: 1
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true
    },
    action: {
      type: String,
      enum: AUDIT_ACTIONS,
      required: true,
      index: true
    },
    result: {
      type: String,
      enum: ['SUCCESS', 'DENIED'],
      required: true,
      index: true
    },
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      default: null,
      index: true
    },
    targetUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
      index: true
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    previousHash: {
      type: String,
      required: true
    },
    entryHash: {
      type: String,
      required: true,
      unique: true
    }
  },
  {
    versionKey: false
  }
);

auditLogSchema.index({ documentId: 1, timestamp: -1 });
auditLogSchema.index({ actorId: 1, timestamp: -1 });

// Application-level immutability guards: AuditLog entries are strictly append-only.
// Note: This protects against accidental or application-layer mutation; database-level
// least-privilege roles (insert + find only) must also be enforced on MongoDB Atlas.
const blockMutation = function (next) {
  next(new Error('SECURITY VIOLATION: AuditLog entries are append-only and immutable.'));
};

for (const hook of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'findOneAndReplace',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete'
]) {
  auditLogSchema.pre(hook, blockMutation);
}

export const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
