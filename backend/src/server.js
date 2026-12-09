import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase, syncAllIndexes } from './config/db.js';
import { config } from './config/env.js';
import serverlessHandler from './serverless.js';

async function startServer() {
  if (config.configErrors.length > 0) {
    const details = config.configErrors.map((e) => e.message).join(' ');
    throw new Error(`Configuration validation failed: ${details}`);
  }

  await connectDatabase();
  await syncAllIndexes();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(
      `[TRUSTVAULT] API server running on port ${config.port} (${config.nodeEnv}) using ${config.privateStorageProvider} private storage.`
    );
  });

  const shutdown = async (signal) => {
    console.log(`[TRUSTVAULT] Received ${signal}. Closing server...`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

// Guard against Vercel Express framework auto-detection importing src/server.js directly:
// never call app.listen() or process.exit() inside a Vercel serverless environment.
if (process.env.VERCEL !== '1') {
  startServer().catch((err) => {
    console.error('[TRUSTVAULT] Fatal startup error:', err);
    process.exit(1);
  });
}

export default serverlessHandler;
