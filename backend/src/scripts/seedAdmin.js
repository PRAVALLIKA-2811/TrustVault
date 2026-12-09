import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase, syncAllIndexes } from '../config/db.js';
import { config } from '../config/env.js';
import { User } from '../models/User.js';
import { isValidEmail, validatePasswordStrength } from '../utils/sanitize.js';

/**
 * Protected CLI script to provision the initial administrator account.
 * Reads ADMIN_EMAIL, ADMIN_PASSWORD, and ADMIN_NAME from environment variables
 * so credentials are never hardcoded in source control.
 */
async function seedAdmin() {
  const email = config.adminEmail;
  const password = config.adminPassword;
  const name = config.adminName;

  if (!isValidEmail(email)) {
    throw new Error('ADMIN_EMAIL environment variable must be set to a valid email address.');
  }

  const strength = validatePasswordStrength(password);
  if (!strength.valid) {
    throw new Error(`ADMIN_PASSWORD is weak or missing: ${strength.message}`);
  }

  await connectDatabase();
  await syncAllIndexes();

  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
      console.log(`[SEED] Elevated existing user ${email} to admin role.`);
    } else {
      console.log(`[SEED] Admin account ${email} already exists.`);
    }
  } else {
    const passwordHash = await bcrypt.hash(password, 12);
    await User.create({
      name,
      email,
      passwordHash,
      role: 'admin'
    });
    console.log(`[SEED] Created initial administrator account for ${email}.`);
  }

  await disconnectDatabase();
}

seedAdmin().catch(async (err) => {
  console.error('[SEED ERROR]', err.message);
  await disconnectDatabase();
  process.exit(1);
});
