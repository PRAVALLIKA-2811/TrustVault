import { connectDatabase, disconnectDatabase, syncAllIndexes } from '../config/db.js';
// Import all models so Mongoose registers every schema before syncing indexes
import '../models/User.js';
import '../models/Document.js';
import '../models/Share.js';
import '../models/AuditLog.js';

async function run() {
  await connectDatabase();
  await syncAllIndexes();
  console.log('[INDEXES] All MongoDB indexes synchronized successfully.');
  await disconnectDatabase();
}

run().catch(async (err) => {
  console.error('[INDEXES ERROR]', err);
  await disconnectDatabase();
  process.exit(1);
});
