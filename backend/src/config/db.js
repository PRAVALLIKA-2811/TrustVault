import mongoose from 'mongoose';
import { config } from './env.js';

// Global connection cache prevents opening new MongoDB connections on every
// Vercel serverless invocation while recovering cleanly from transient failures.
const cache = globalThis.__trustvaultMongoCache || {
  conn: null,
  promise: null,
  indexesSynced: false
};
globalThis.__trustvaultMongoCache = cache;

/**
 * Connects to MongoDB Atlas (or configured URI) using a serverless-safe cached connection.
 */
export async function connectDatabase(uri = config.mongodbUri) {
  if (!uri) {
    throw new Error('MONGODB_URI is not configured.');
  }

  mongoose.set('strictQuery', true);

  if (cache.conn && mongoose.connection.readyState === 1) {
    return cache.conn;
  }

  if (!cache.promise) {
    cache.promise = mongoose
      .connect(uri, {
        autoIndex: true,
        bufferCommands: false,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 20000
      })
      .then((mongooseInstance) => mongooseInstance.connection)
      .catch((err) => {
        cache.promise = null;
        cache.conn = null;
        throw err;
      });
  }

  cache.conn = await cache.promise;
  return cache.conn;
}

export async function syncAllIndexes() {
  if (cache.indexesSynced && (config.isProd || config.isVercel)) {
    return;
  }
  const models = mongoose.modelNames();
  for (const name of models) {
    await mongoose.model(name).syncIndexes();
  }
  cache.indexesSynced = true;
}

export async function disconnectDatabase() {
  cache.conn = null;
  cache.promise = null;
  cache.indexesSynced = false;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
