import fs from 'fs/promises';
import path from 'path';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase, syncAllIndexes } from '../config/db.js';
import { config } from '../config/env.js';
import { User } from '../models/User.js';

/**
 * Local development launcher used by `npm run dev`.
 * - If MONGODB_URI is configured (e.g., in backend/.env), connects to that database.
 * - Otherwise, automatically launches a persisted local mongod instance in
 *   backend/storage/dev-mongo so `npm run dev` works without external MongoDB.
 */
async function startDevServer() {
  let mongoServer = null;
  const hasExplicitMongoUri = Boolean(process.env.MONGODB_URI && process.env.MONGODB_URI.trim());

  if (hasExplicitMongoUri) {
    await connectDatabase(config.mongodbUri);
  } else {
    const dbPath = path.resolve(config.localStorageDir, '../dev-mongo');
    await fs.mkdir(dbPath, { recursive: true });

    mongoServer = await MongoMemoryServer.create({
      instance: {
        dbPath,
        storageEngine: 'wiredTiger'
      }
    });

    await connectDatabase(mongoServer.getUri());
  }

  await syncAllIndexes();

  // Optionally seed dev admin if ADMIN_EMAIL and ADMIN_PASSWORD are provided in env
  if (config.adminEmail && config.adminPassword) {
    const existing = await User.findOne({ email: config.adminEmail });
    if (!existing) {
      const passwordHash = await bcrypt.hash(config.adminPassword, 10);
      await User.create({
        name: config.adminName,
        email: config.adminEmail,
        passwordHash,
        role: 'admin'
      });
      console.log(`[TRUSTVAULT DEV] Seeded admin account: ${config.adminEmail}`);
    }
  }

  const app = createApp();
  const server = app.listen(config.port, () => {
    const dbMode = hasExplicitMongoUri ? 'configured MONGODB_URI' : 'local persisted mongod';
    console.log(
      `[TRUSTVAULT DEV] API running on http://localhost:${config.port} (CORS allowed: ${config.frontendUrl}) using ${dbMode}`
    );
  });

  server.on('error', async (err) => {
    if (err?.code === 'EADDRINUSE') {
      console.error(
        `[TRUSTVAULT DEV] Port ${config.port} is already in use by another process. Stop that process or start with a free port (e.g., $env:PORT="5055"; npm.cmd run dev).`
      );
    } else {
      console.error('[TRUSTVAULT DEV] Server error:', err);
    }
    await disconnectDatabase();
    if (mongoServer) await mongoServer.stop();
    process.exit(1);
  });

  const shutdown = async () => {
    server.close(async () => {
      await disconnectDatabase();
      if (mongoServer) {
        await mongoServer.stop();
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startDevServer().catch((err) => {
  console.error('[TRUSTVAULT DEV] Failed to start:', err);
  process.exit(1);
});
