import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  buildSamplePdfBuffer,
  clearTestDatabase,
  setupTestEnvironment,
  teardownTestEnvironment
} from './setup.js';
import serverlessHandler from '../../api/index.js';
import catchAllHandler from '../../api/[...path].js';
import backendCatchAllHandler from '../api/[...path].js';

describe('Vercel Serverless Handler Integration', () => {
  beforeAll(async () => {
    await setupTestEnvironment();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterAll(async () => {
    await teardownTestEnvironment();
  });

  it('routes /api/health and /api/auth/csrf-token through root api/index.js without app.listen', async () => {
    const healthRes = await request(serverlessHandler).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toEqual({ status: 'ok', service: 'trustvault-api' });

    const catchAllHealth = await request(catchAllHandler).get('/api/health');
    expect(catchAllHealth.status).toBe(200);

    const backendCatchAllHealth = await request(backendCatchAllHandler).get('/api/health');
    expect(backendCatchAllHealth.status).toBe(200);

    const rootHealth = await request(serverlessHandler).get('/');
    expect(rootHealth.status).toBe(200);
    expect(rootHealth.body).toEqual({ status: 'ok', service: 'trustvault-api' });

    const prevVercel = process.env.VERCEL;
    process.env.VERCEL = '1';
    try {
      const { default: serverExport } = await import('../src/server.js');
      const serverExportRes = await request(serverExport).get('/api/health');
      expect(serverExportRes.status).toBe(200);
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }

    const csrfRes = await request(serverlessHandler).get('/api/auth/csrf-token');
    expect(csrfRes.status).toBe(200);
    expect(typeof csrfRes.body.csrfToken).toBe('string');
    expect(csrfRes.body.csrfToken.length).toBeGreaterThan(32);
  });

  it('enforces upload, VIEW/DOWNLOAD permissions, and immediate revocation via Vercel serverless handler', async () => {
    const alice = request.agent(serverlessHandler);
    const bob = request.agent(serverlessHandler);

    const aliceReg = await alice.post('/api/auth/register').send({
      name: 'Alice Serverless',
      email: 'alice.sls@trustvault.test',
      password: 'StrongPassword!123'
    });
    expect(aliceReg.status).toBe(201);
    const aliceCsrf = aliceReg.body.csrfToken;

    const bobReg = await bob.post('/api/auth/register').send({
      name: 'Bob Serverless',
      email: 'bob.sls@trustvault.test',
      password: 'StrongPassword!123'
    });
    expect(bobReg.status).toBe(201);

    const uploadRes = await alice
      .post('/api/documents/upload')
      .set('X-CSRF-Token', aliceCsrf)
      .attach('file', buildSamplePdfBuffer('Serverless Confidential'), {
        filename: 'serverless.pdf',
        contentType: 'application/pdf'
      });
    expect(uploadRes.status).toBe(201);
    const docId = uploadRes.body.document._id;

    // Unshared Bob is denied (G1)
    expect((await bob.get(`/api/documents/${docId}/view`)).status).toBe(403);

    // Share VIEW only (G3)
    const shareRes = await alice
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', aliceCsrf)
      .send({ recipientEmail: 'bob.sls@trustvault.test', permission: 'VIEW' });
    expect(shareRes.status).toBe(201);
    const shareId = shareRes.body.share._id;

    expect((await bob.get(`/api/documents/${docId}/view`)).status).toBe(200);
    expect((await bob.get(`/api/documents/${docId}/download`)).status).toBe(403);

    // Revoke immediately (G2)
    expect(
      (
        await alice
          .delete(`/api/documents/${docId}/shares/${shareId}`)
          .set('X-CSRF-Token', aliceCsrf)
      ).status
    ).toBe(200);
    expect((await bob.get(`/api/documents/${docId}/view`)).status).toBe(403);
  });

  it('fails closed with 503 diagnostic JSON instead of throwing when Vercel prod env vars are missing', async () => {
    vi.resetModules();
    const prevNodeEnv = process.env.NODE_ENV;
    const prevVercel = process.env.VERCEL;
    const prevMongo = process.env.MONGODB_URI;
    const prevJwt = process.env.JWT_SECRET;
    const prevCookie = process.env.COOKIE_SECRET;
    const prevProvider = process.env.PRIVATE_STORAGE_PROVIDER;

    try {
      process.env.NODE_ENV = 'production';
      process.env.VERCEL = '1';
      delete process.env.MONGODB_URI;
      delete process.env.JWT_SECRET;
      delete process.env.COOKIE_SECRET;
      process.env.PRIVATE_STORAGE_PROVIDER = 'local';

      const { default: prodHandler } = await import('../src/serverless.js');
      const res = await request(prodHandler).get('/api/health');
      expect(res.status).toBe(503);
      expect(res.body.missingOrInvalidEnv).toEqual(
        expect.arrayContaining([
          'MONGODB_URI',
          'JWT_SECRET',
          'COOKIE_SECRET',
          'PRIVATE_STORAGE_PROVIDER'
        ])
      );
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevMongo === undefined) delete process.env.MONGODB_URI;
      else process.env.MONGODB_URI = prevMongo;
      if (prevJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevJwt;
      if (prevCookie === undefined) delete process.env.COOKIE_SECRET;
      else process.env.COOKIE_SECRET = prevCookie;
      if (prevProvider === undefined) delete process.env.PRIVATE_STORAGE_PROVIDER;
      else process.env.PRIVATE_STORAGE_PROVIDER = prevProvider;
      vi.resetModules();
    }
  });
});
