import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env if present (in production platforms like Render, env vars are injected directly)
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

function requireSecret(name, devFallback) {
  const value = process.env[name];
  if (value && value.trim().length > 0) {
    if (isProd && value.length < 32) {
      throw new Error(`SECURITY CONFIG ERROR: ${name} must be at least 32 characters in production.`);
    }
    return value.trim();
  }
  if (isProd) {
    throw new Error(`SECURITY CONFIG ERROR: Missing required environment variable ${name} in production.`);
  }
  return devFallback;
}

function parseStorageCredentials(raw) {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}

function normalizeOrigin(rawUrl, fallback) {
  const value = (rawUrl || fallback).trim().replace(/\/+$/, '');
  try {
    return new URL(value).origin;
  } catch {
    return value;
  }
}

export const config = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv,
  isProd,
  isTest,
  mongodbUri:
    process.env.MONGODB_URI ||
    (isProd
      ? (() => {
          throw new Error('SECURITY CONFIG ERROR: MONGODB_URI is required in production.');
        })()
      : 'mongodb://127.0.0.1:27017/trustvault'),
  jwtSecret: requireSecret('JWT_SECRET', 'dev-only-jwt-secret-change-me-at-least-32-chars-long'),
  cookieSecret: requireSecret('COOKIE_SECRET', 'dev-only-cookie-secret-change-me-at-least-32-chars'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '4h',
  frontendUrl: normalizeOrigin(process.env.FRONTEND_URL, 'http://localhost:5173'),
  privateStorageProvider: (process.env.PRIVATE_STORAGE_PROVIDER || 'local').toLowerCase(),
  privateStorageCredentials: parseStorageCredentials(process.env.PRIVATE_STORAGE_CREDENTIALS),
  localStorageDir: path.resolve(__dirname, '../../storage/private'),
  maxFileSize: Number(process.env.MAX_FILE_SIZE) || 10 * 1024 * 1024, // 10 MB default
  adminEmail: (process.env.ADMIN_EMAIL || '').toLowerCase().trim(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: process.env.ADMIN_NAME || 'TrustVault Administrator'
};
