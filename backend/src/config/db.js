import mongoose from 'mongoose';
import { config } from './env.js';

/**
 * Connects to MongoDB Atlas (or configured URI) with strict connection settings.
 * Also synchronizes schema indexes so unique and partial indexes (e.g., active shares,
 * monotonic audit sequences) are guaranteed to exist at runtime.
 */
export async function connectDatabase(uri = config.mongodbUri) {
  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    autoIndex: true,
    serverSelectionTimeoutMS: 15000
  });

  return mongoose.connection;
}

export async function syncAllIndexes() {
  const models = mongoose.modelNames();
  for (const name of models) {
    await mongoose.model(name).syncIndexes();
  }
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
