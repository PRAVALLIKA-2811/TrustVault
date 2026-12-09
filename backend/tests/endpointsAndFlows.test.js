import fs from 'fs/promises';
import path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { config } from '../src/config/env.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Document } from '../src/models/Document.js';
import { Share } from '../src/models/Share.js';
import { verifyAuditChain } from '../src/services/auditService.js';
import {
  buildSamplePdfBuffer,
  clearTestDatabase,
  createAdminAgent,
  createTestApp,
  registerAndLoginAgent,
  setupTestEnvironment,
  teardownTestEnvironment
} from './setup.js';

describe('TRUSTVAULT Endpoint Coverage, Lifecycle & Integrity Checks', () => {
  let app;

  beforeAll(async () => {
    await setupTestEnvironment();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    app = createTestApp();
  });

  afterAll(async () => {
    await teardownTestEnvironment();
  });

  it('records LOGIN_DENIED on invalid credentials and LOGOUT on sign-out, clearing session cookies', async () => {
    const alice = await registerAndLoginAgent(app, {
      name: 'Alice',
      email: 'alice@trustvault.test'
    });

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'alice@trustvault.test', password: 'WrongPassword!123' });
    expect(badLogin.status).toBe(401);

    const deniedCount = await AuditLog.countDocuments({
      actorId: alice.user._id,
      action: 'LOGIN_DENIED',
      result: 'DENIED'
    });
    expect(deniedCount).toBe(1);

    const logoutRes = await alice.agent
      .post('/api/auth/logout')
      .set('X-CSRF-Token', alice.csrfToken);
    expect(logoutRes.status).toBe(200);

    const logoutCount = await AuditLog.countDocuments({
      actorId: alice.user._id,
      action: 'LOGOUT',
      result: 'SUCCESS'
    });
    expect(logoutCount).toBe(1);

    // Subsequent authenticated request with cleared cookie must fail with 401
    const meAfterLogout = await alice.agent.get('/api/auth/me');
    expect(meAfterLogout.status).toBe(401);
  });

  it('ignores client-supplied ownerId on share, updates shared-with-me and dashboard stats, and cleans storage on delete', async () => {
    const alice = await registerAndLoginAgent(app, {
      name: 'Alice Owner',
      email: 'alice@trustvault.test'
    });
    const bob = await registerAndLoginAgent(app, {
      name: 'Bob Recipient',
      email: 'bob@trustvault.test'
    });

    const uploadRes = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSamplePdfBuffer('Private Contract'), {
        filename: 'contract.pdf',
        contentType: 'application/pdf'
      });
    const docId = uploadRes.body.document._id;

    // Verify private file was written on disk
    const rawDoc = await Document.findById(docId).lean();
    const privatePath = path.join(config.localStorageDir, rawDoc.storageKey);
    await expect(fs.access(privatePath)).resolves.toBeUndefined();

    // User search returns minimal safe fields only
    const searchRes = await alice.agent.get('/api/users/search?email=bob');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.users).toHaveLength(1);
    expect(searchRes.body.users[0].passwordHash).toBeUndefined();
    expect(searchRes.body.users[0].role).toBeUndefined();

    // Even if client tries passing spoofed ownerId in body, server enforces true doc.ownerId
    const shareRes = await alice.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({
        ownerId: bob.user._id,
        recipientId: bob.user._id,
        permission: 'VIEW'
      });
    expect(shareRes.status).toBe(201);
    expect(shareRes.body.share.ownerId).toBe(alice.user._id);

    // Bob sees document in /shared and dashboard stats
    const bobShared = await bob.agent.get('/api/documents/shared');
    expect(bobShared.status).toBe(200);
    expect(bobShared.body.documents).toHaveLength(1);
    expect(bobShared.body.documents[0].permission).toBe('VIEW');

    const aliceStats = await alice.agent.get('/api/dashboard/stats');
    expect(aliceStats.status).toBe(200);
    expect(aliceStats.body.stats.totalUploads).toBe(1);
    expect(aliceStats.body.stats.sharedDocuments).toBe(1);

    // Owner deletes document -> private storage file + shares + doc deleted, DELETE audited
    const delRes = await alice.agent
      .delete(`/api/documents/${docId}`)
      .set('X-CSRF-Token', alice.csrfToken);
    expect(delRes.status).toBe(200);

    await expect(fs.access(privatePath)).rejects.toThrow();
    expect(await Share.countDocuments({ documentId: docId })).toBe(0);
    expect((await bob.agent.get('/api/documents/shared')).body.documents).toHaveLength(0);
    expect((await alice.agent.get(`/api/documents/${docId}/view`)).status).toBe(404);
    expect(
      await AuditLog.countDocuments({ documentId: docId, action: 'DELETE', result: 'SUCCESS' })
    ).toBe(1);
  });

  it('detects deleted audit entries in verifyAuditChain', async () => {
    const admin = await createAdminAgent(app);
    const alice = await registerAndLoginAgent(app, {
      name: 'Alice',
      email: 'alice@trustvault.test'
    });

    await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSamplePdfBuffer(), { filename: 'one.pdf', contentType: 'application/pdf' });

    await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSamplePdfBuffer(), { filename: 'two.pdf', contentType: 'application/pdf' });

    // Remove sequence #2 directly from Mongo collection to simulate log deletion
    await AuditLog.collection.deleteOne({ sequence: 2 });

    const verifyRes = await admin.agent
      .post('/api/admin/audit/verify')
      .set('X-CSRF-Token', admin.csrfToken);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verification.valid).toBe(false);
    expect(verifyRes.body.verification.reason).toMatch(/discontinuity/i);

    const direct = await verifyAuditChain();
    expect(direct.valid).toBe(false);
  });

  it('supports CORS and full register/login/me/logout flow for Vercel production and localhost origins while blocking untrusted origins', async () => {
    for (const origin of ['https://trustvault-frontend-bice.vercel.app', 'http://localhost:5173']) {
      const agent = request.agent(app);
      const email = `user.${origin.includes('vercel') ? 'prod' : 'local'}@trustvault.test`;

      const preflight = await request(app)
        .options('/api/auth/login')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST');
      expect(preflight.status).toBe(204);
      expect(preflight.headers['access-control-allow-origin']).toBe(origin);
      expect(preflight.headers['access-control-allow-credentials']).toBe('true');

      const regRes = await agent
        .post('/api/auth/register')
        .set('Origin', origin)
        .send({ name: 'Flow User', email, password: 'StrongPassword!123' });
      expect(regRes.status).toBe(201);
      expect(regRes.headers['access-control-allow-origin']).toBe(origin);

      const meRes = await agent.get('/api/auth/me').set('Origin', origin);
      expect(meRes.status).toBe(200);
      expect(meRes.body.user.email).toBe(email);

      const logoutRes = await agent
        .post('/api/auth/logout')
        .set('Origin', origin)
        .set('X-CSRF-Token', meRes.body.csrfToken);
      expect(logoutRes.status).toBe(200);

      expect((await agent.get('/api/auth/me').set('Origin', origin)).status).toBe(401);

      const loginRes = await agent
        .post('/api/auth/login')
        .set('Origin', origin)
        .send({ email, password: 'StrongPassword!123' });
      expect(loginRes.status).toBe(200);
      expect((await agent.get('/api/auth/me').set('Origin', origin)).status).toBe(200);
    }

    const evilCors = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil-site.example.com');
    expect(evilCors.status).toBe(403);
  });
});
