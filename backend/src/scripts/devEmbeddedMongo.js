import fs from 'fs/promises';
import path from 'path';
import bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase, syncAllIndexes } from '../config/db.js';
import { config } from '../config/env.js';
import { User } from '../models/User.js';

/**
 * Local development launcher using an embedded mongod instance (mongodb-memory-server)
 * persisted to backend/storage/dev-mongo so the project can be executed locally without
 * an external MongoDB daemon or Atlas cluster configured.
 */
async function startEmbeddedDev() {
  const dbPath = path.resolve(config.localStorageDir, '../dev-mongo');
  await fs.mkdir(dbPath, { recursive: true });

  const mongoServer = await MongoMemoryServer.create({
    instance: {
      dbPath,
      storageEngine: 'wiredTiger'
    }
  });

  const uri = mongoServer.getUri();
  await connectDatabase(uri);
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
    console.log(
      `[TRUSTVAULT DEV] API running on http://localhost:${config.port} (CORS allowed: ${config.frontendUrl}) with local mongod (${dbPath})`
    );
  });

  const shutdown = async () => {
    server.close(async () => {
      await disconnectDatabase();
      await mongoServer.stop();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startEmbeddedDev().catch((err) => {
  console.error('[TRUSTVAULT DEV] Failed to start:', err);
  process.exit(1);
});
