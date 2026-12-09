import fs from 'fs/promises';
import path from 'path';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import AdmZip from 'adm-zip';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase, syncAllIndexes } from '../src/config/db.js';
import { config } from '../src/config/env.js';
import { User } from '../src/models/User.js';

let mongoServer;

export async function setupTestEnvironment() {
  process.env.NODE_ENV = 'test';
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await connectDatabase(uri);
  await syncAllIndexes();
}

export async function clearTestDatabase() {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
  // Clean up test private storage directory
  await fs.rm(config.localStorageDir, { recursive: true, force: true }).catch(() => {});
}

export async function teardownTestEnvironment() {
  await fs.rm(config.localStorageDir, { recursive: true, force: true }).catch(() => {});
  await disconnectDatabase();
  if (mongoServer) {
    await mongoServer.stop();
  }
}

export function createTestApp(rateLimits = { loginMax: 100, registerMax: 100, uploadMax: 100, apiMax: 1000 }) {
  return createApp({ rateLimits });
}

export async function registerAndLoginAgent(app, { name, email, password = 'StrongPassword!123' }) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({ name, email, password });
  if (res.status !== 201) {
    throw new Error(`Failed to register ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return {
    agent,
    user: res.body.user,
    csrfToken: res.body.csrfToken
  };
}

export async function createAdminAgent(app, { name = 'Admin User', email = 'admin@trustvault.test', password = 'AdminPassword!123' } = {}) {
  const passwordHash = await bcrypt.hash(password, 8);
  const admin = await User.create({
    name,
    email,
    passwordHash,
    role: 'admin'
  });

  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`Failed to login admin: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return {
    agent,
    user: res.body.user,
    adminRecord: admin,
    csrfToken: res.body.csrfToken
  };
}

export function buildSamplePdfBuffer(text = 'TrustVault Confidential Document') {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${text}\n%%EOF\n`,
    'utf8'
  );
}

export function buildSamplePngBuffer() {
  // Valid 8-byte PNG header + minimal IHDR-like chunk bytes
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89
  ]);
}

export function buildSampleDocxBuffer() {
  const zip = new AdmZip();
  zip.addFile('[Content_Types].xml', Buffer.from('<Types></Types>', 'utf8'));
  zip.addFile('word/document.xml', Buffer.from('<w:document>Hello TrustVault</w:document>', 'utf8'));
  return zip.toBuffer();
}
