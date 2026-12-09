import mongoose from 'mongoose';

const documentSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255
    },
    // Server-generated random identifier; never derived from client-supplied filename
    storageKey: {
      type: String,
      required: true,
      unique: true
    },
    storageProvider: {
      type: String,
      enum: ['local', 'cloudinary'],
      required: true
    },
    storageResourceType: {
      type: String,
      enum: ['local', 'raw', 'image'],
      default: 'local'
    },
    mimeType: {
      type: String,
      required: true
    },
    size: {
      type: Number,
      required: true,
      min: 1
    },
    sha256: {
      type: String,
      required: true
    }
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        // Never leak internal storage keys or paths to API consumers
        delete ret.storageKey;
        delete ret.storageProvider;
        delete ret.storageResourceType;
        delete ret.__v;
        return ret;
      }
    }
  }
);

documentSchema.index({ ownerId: 1, createdAt: -1 });

export const Document = mongoose.models.Document || mongoose.model('Document', documentSchema);
