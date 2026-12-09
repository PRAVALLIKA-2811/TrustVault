import mongoose from 'mongoose';

const shareSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
      index: true
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    permission: {
      type: String,
      enum: ['VIEW', 'DOWNLOAD'],
      required: true
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'REVOKED'],
      default: 'ACTIVE',
      required: true
    },
    createdAt: {
      type: Date,
      default: Date.now,
      required: true
    },
    revokedAt: {
      type: Date,
      default: null
    }
  },
  {
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      }
    }
  }
);

// Enforce at most one ACTIVE share per (documentId, recipientId) at the database layer,
// preventing duplicate active grants even under concurrent requests, while retaining REVOKED history.
shareSchema.index(
  { documentId: 1, recipientId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'ACTIVE' }
  }
);

shareSchema.index({ recipientId: 1, status: 1, createdAt: -1 });
shareSchema.index({ documentId: 1, status: 1 });

export const Share = mongoose.models.Share || mongoose.model('Share', shareSchema);
