import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env if present (on Vercel/Render, env vars are injected directly)
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';
const isVercel = process.env.VERCEL === '1';
const isRender = process.env.RENDER === 'true';
const isProd = nodeEnv === 'production' || (!isTest && (isVercel || isRender));

const configErrors = [];

function resolveSecret(name, devFallback) {
  const value = process.env[name];
  if (value && value.trim().length > 0) {
    const trimmed = value.trim();
    if (/replace_with_|your_/i.test(trimmed)) {
      configErrors.push({
        key: name,
        message: `${name} still contains a placeholder value from .env.example. Generate a real cryptographic secret.`
      });
    } else if (isProd && trimmed.length < 32) {
      configErrors.push({
        key: name,
        message: `${name} must be at least 32 characters in production.`
      });
    }
    return trimmed;
  }
  if (isProd) {
    configErrors.push({
      key: name,
      message: `Missing required environment variable ${name} in production.`
    });
    return '';
  }
  return devFallback;
}

function resolveMongoUri() {
  const value = process.env.MONGODB_URI;
  if (value && value.trim().length > 0) {
    let trimmed = value.trim();
    // Handle accidental "MONGODB_URI=..." or surrounding quotes pasted into hosting UI
    if (/^MONGODB_URI\s*=/i.test(trimmed)) {
      trimmed = trimmed.replace(/^MONGODB_URI\s*=\s*/i, '').trim();
    }
    if (
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ) {
      trimmed = trimmed.slice(1, -1).trim();
    }

    if (
      trimmed.includes('<cluster>') ||
      trimmed.includes('<username>') ||
      trimmed.includes('<password>')
    ) {
      configErrors.push({
        key: 'MONGODB_URI',
        message:
          'MONGODB_URI contains placeholder values (<username>, <password>, or <cluster>). Paste your real MongoDB Atlas connection string in Render/Vercel Environment Variables.'
      });
    } else if (!/^mongodb(\+srv)?:\/\//i.test(trimmed)) {
      configErrors.push({
        key: 'MONGODB_URI',
        message:
          'MONGODB_URI must start with "mongodb://" or "mongodb+srv://" (check for extra text, quotes, or an Atlas webpage URL instead of the Drivers connection string).'
      });
    } else {
      const authority = trimmed.replace(/^mongodb(\+srv)?:\/\//i, '').split('/')[0];
      if (authority.includes('<') || authority.includes('>')) {
        configErrors.push({
          key: 'MONGODB_URI',
          message:
            'MONGODB_URI contains < or > brackets around your username or password. Remove the < and > characters in Render Environment -> MONGODB_URI.'
        });
      } else if ((authority.match(/@/g) || []).length > 1) {
        configErrors.push({
          key: 'MONGODB_URI',
          message:
            'MONGODB_URI password contains an unencoded "@" character. Change your MongoDB Atlas password to letters & numbers only, or replace "@" in the password with "%40".'
        });
      }
    }
    return trimmed;
  }
  if (isProd) {
    configErrors.push({
      key: 'MONGODB_URI',
      message: 'Missing required environment variable MONGODB_URI in production.'
    });
    return '';
  }
  return 'mongodb://127.0.0.1:27017/trustvault';
}

function parseStorageCredentials(raw) {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}

function normalizeOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let value = rawUrl.trim().replace(/\/+$/, '');
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) {
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(value);
    value = `${isLocal ? 'http' : 'https'}://${value}`;
  }
  try {
    return new URL(value).origin;
  } catch {
    return value;
  }
}

const DEFAULT_DEPLOYED_ORIGINS = ['https://trustvault-frontend-bice.vercel.app'];
const LOCAL_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174'
];

function buildAllowedOrigins() {
  const origins = new Set();

  if (process.env.FRONTEND_URL) {
    for (const part of process.env.FRONTEND_URL.split(',')) {
      const normalized = normalizeOrigin(part);
      if (normalized) origins.add(normalized);
    }
  }

  for (const deployed of DEFAULT_DEPLOYED_ORIGINS) {
    origins.add(deployed);
  }

  if (process.env.DISABLE_LOCALHOST_CORS !== 'true') {
    for (const localOrigin of LOCAL_DEV_ORIGINS) {
      origins.add(localOrigin);
    }
  }

  // Automatically trust same-project Vercel deployment & preview domains when running on Vercel
  if (isVercel) {
    for (const host of [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL
    ]) {
      if (host && host.trim()) {
        const withProtocol = host.startsWith('http') ? host : `https://${host.trim()}`;
        const normalized = normalizeOrigin(withProtocol);
        if (normalized) origins.add(normalized);
      }
    }
  }

  return Array.from(origins);
}

const privateStorageProvider = (process.env.PRIVATE_STORAGE_PROVIDER || 'local').toLowerCase().trim();
const privateStorageCredentials = parseStorageCredentials(process.env.PRIVATE_STORAGE_CREDENTIALS);

// Vercel serverless functions have a read-only filesystem; persistent object storage is mandatory.
if (isVercel && privateStorageProvider !== 'cloudinary') {
  configErrors.push({
    key: 'PRIVATE_STORAGE_PROVIDER',
    message:
      'PRIVATE_STORAGE_PROVIDER must be set to "cloudinary" on Vercel because serverless filesystems are read-only and non-persistent.'
  });
}

if (
  privateStorageProvider === 'cloudinary' &&
  (!privateStorageCredentials.cloudName ||
    !privateStorageCredentials.apiKey ||
    !privateStorageCredentials.apiSecret)
) {
  configErrors.push({
    key: 'PRIVATE_STORAGE_CREDENTIALS',
    message:
      'PRIVATE_STORAGE_CREDENTIALS must contain valid JSON with cloudName, apiKey, and apiSecret when PRIVATE_STORAGE_PROVIDER=cloudinary.'
  });
}

const allowedOrigins = buildAllowedOrigins();

export const config = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv,
  isProd,
  isTest,
  isVercel,
  configErrors,
  mongodbUri: resolveMongoUri(),
  jwtSecret: resolveSecret('JWT_SECRET', 'dev-only-jwt-secret-change-me-at-least-32-chars-long'),
  cookieSecret: resolveSecret('COOKIE_SECRET', 'dev-only-cookie-secret-change-me-at-least-32-chars'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '4h',
  frontendUrl: allowedOrigins[0] || 'http://localhost:5173',
  allowedOrigins,
  privateStorageProvider,
  privateStorageCredentials,
  localStorageDir: path.resolve(__dirname, '../../storage/private'),
  maxFileSize: Number(process.env.MAX_FILE_SIZE) || 10 * 1024 * 1024, // 10 MB default
  adminEmail: (process.env.ADMIN_EMAIL || '').toLowerCase().trim(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: process.env.ADMIN_NAME || 'TrustVault Administrator'
};
