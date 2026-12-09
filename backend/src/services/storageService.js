import crypto from 'crypto';
import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';
import { Readable } from 'stream';
import { v2 as cloudinary } from 'cloudinary';
import { config } from '../config/env.js';

const STORAGE_KEY_PATTERN = /^[a-f0-9-]{32,80}$/;

let cloudinaryConfigured = false;

function ensureCloudinaryConfigured() {
  if (cloudinaryConfigured) return;
  const creds = config.privateStorageCredentials || {};
  if (!creds.cloudName || !creds.apiKey || !creds.apiSecret) {
    throw new Error(
      'PRIVATE_STORAGE_CREDENTIALS must specify cloudName, apiKey, and apiSecret when PRIVATE_STORAGE_PROVIDER=cloudinary.'
    );
  }
  cloudinary.config({
    cloud_name: creds.cloudName,
    api_key: creds.apiKey,
    api_secret: creds.apiSecret,
    secure: true
  });
  cloudinaryConfigured = true;
}

export function generateStorageKey() {
  return `${crypto.randomUUID()}-${crypto.randomBytes(8).toString('hex')}`;
}

function assertValidStorageKey(storageKey) {
  if (typeof storageKey !== 'string' || !STORAGE_KEY_PATTERN.test(storageKey)) {
    throw new Error('Invalid storageKey format.');
  }
}

function resolveSafeLocalPath(storageKey) {
  assertValidStorageKey(storageKey);
  const baseDir = path.resolve(config.localStorageDir);
  const targetPath = path.resolve(baseDir, storageKey);
  if (!targetPath.startsWith(baseDir + path.sep)) {
    throw new Error('SECURITY VIOLATION: Resolved storage path escaped private directory.');
  }
  return targetPath;
}

/**
 * Stores an uploaded buffer in private, non-public storage.
 * Never returns public URLs.
 */
export async function storePrivateFile({ buffer, storageKey, resourceType = 'raw' }) {
  assertValidStorageKey(storageKey);

  if (config.privateStorageProvider === 'cloudinary') {
    ensureCloudinaryConfigured();
    const folder = config.privateStorageCredentials?.folder || 'trustvault-private';
    const publicId = `${folder}/${storageKey}`;

    await new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          resource_type: resourceType === 'image' ? 'image' : 'raw',
          type: 'authenticated',
          access_mode: 'authenticated',
          overwrite: false
        },
        (err, result) => {
          if (err) return reject(err);
          return resolve(result);
        }
      );
      Readable.from(buffer).pipe(uploadStream);
    });

    return {
      storageProvider: 'cloudinary',
      storageResourceType: resourceType === 'image' ? 'image' : 'raw'
    };
  }

  // Local private development/test storage (outside any static web root)
  const targetPath = resolveSafeLocalPath(storageKey);
  await fsPromises.mkdir(path.dirname(targetPath), { recursive: true });
  await fsPromises.writeFile(targetPath, buffer, { flag: 'wx', mode: 0o600 });

  return {
    storageProvider: 'local',
    storageResourceType: 'local'
  };
}

/**
 * Opens a readable Node stream from private storage for authenticated backend proxying.
 * For Cloudinary, generates a short-lived server-side signed authenticated URL and fetches
 * it server-side so raw object URLs are NEVER exposed to the client.
 */
export async function openPrivateFileStream({ storageKey, storageProvider, storageResourceType }) {
  assertValidStorageKey(storageKey);

  if (storageProvider === 'cloudinary') {
    ensureCloudinaryConfigured();
    const folder = config.privateStorageCredentials?.folder || 'trustvault-private';
    const publicId = `${folder}/${storageKey}`;
    const expiresAt = Math.floor(Date.now() / 1000) + 60; // 60s strictly for backend server fetch

    const signedUrl = cloudinary.utils.private_download_url(publicId, '', {
      resource_type: storageResourceType === 'image' ? 'image' : 'raw',
      type: 'authenticated',
      expires_at: expiresAt
    });

    const response = await fetch(signedUrl);
    if (!response.ok || !response.body) {
      throw new Error(`Failed to retrieve private object from Cloudinary (status ${response.status}).`);
    }
    return Readable.fromWeb(response.body);
  }

  const targetPath = resolveSafeLocalPath(storageKey);
  await fsPromises.access(targetPath, fs.constants.R_OK);
  return fs.createReadStream(targetPath);
}

/**
 * Deletes an object from private storage when a document is deleted by its owner.
 */
export async function deletePrivateFile({ storageKey, storageProvider, storageResourceType }) {
  assertValidStorageKey(storageKey);

  if (storageProvider === 'cloudinary') {
    ensureCloudinaryConfigured();
    const folder = config.privateStorageCredentials?.folder || 'trustvault-private';
    const publicId = `${folder}/${storageKey}`;
    await cloudinary.uploader.destroy(publicId, {
      resource_type: storageResourceType === 'image' ? 'image' : 'raw',
      type: 'authenticated',
      invalidate: true
    });
    return;
  }

  const targetPath = resolveSafeLocalPath(storageKey);
  try {
    await fsPromises.unlink(targetPath);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      throw err;
    }
  }
}
