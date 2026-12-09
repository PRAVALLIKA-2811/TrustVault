import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { AuditLog } from '../src/models/AuditLog.js';
import { Share } from '../src/models/Share.js';
import { User } from '../src/models/User.js';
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

describe('TRUSTVAULT Security Hard Gates (G1 - G5)', () => {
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

  it('G1: Unshared User B is denied access to User A private document content and metadata', async () => {
    const userA = await registerAndLoginAgent(app, {
      name: 'Alice Owner',
      email: 'alice@trustvault.test'
    });
    const userB = await registerAndLoginAgent(app, {
      name: 'Bob Attacker',
      email: 'bob@trustvault.test'
    });

    const pdfBuf = buildSamplePdfBuffer('Top Secret Merger Plan');
    const uploadRes = await userA.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', userA.csrfToken)
      .attach('file', pdfBuf, {
        filename: 'merger-secret.pdf',
        contentType: 'application/pdf'
      });

    expect(uploadRes.status).toBe(201);
    const docId = uploadRes.body.document._id;
    // Storage internals must never leak in API response
    expect(uploadRes.body.document.storageKey).toBeUndefined();

    // User B attempts metadata, view, and download via direct ID
    const metaRes = await userB.agent.get(`/api/documents/${docId}`);
    expect([403, 404]).toContain(metaRes.status);
    expect(JSON.stringify(metaRes.body)).not.toContain('merger-secret.pdf');
    expect(metaRes.body.document).toBeUndefined();

    const viewRes = await userB.agent.get(`/api/documents/${docId}/view`);
    expect([403, 404]).toContain(viewRes.status);
    expect(viewRes.text).not.toContain('Top Secret Merger Plan');

    const dlRes = await userB.agent.get(`/api/documents/${docId}/download`);
    expect([403, 404]).toContain(dlRes.status);
    expect(dlRes.text).not.toContain('Top Secret Merger Plan');
  });

  it('G2: Immediate revocation cuts off User B access on all subsequent requests', async () => {
    const userA = await registerAndLoginAgent(app, {
      name: 'Alice',
      email: 'alice@trustvault.test'
    });
    const userB = await registerAndLoginAgent(app, {
      name: 'Bob',
      email: 'bob@trustvault.test'
    });

    const uploadRes = await userA.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', userA.csrfToken)
      .attach('file', buildSamplePdfBuffer('Quarterly Financials'), {
        filename: 'q4-report.pdf',
        contentType: 'application/pdf'
      });
    const docId = uploadRes.body.document._id;

    // Share with DOWNLOAD permission
    const shareRes = await userA.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', userA.csrfToken)
      .send({ recipientEmail: 'bob@trustvault.test', permission: 'DOWNLOAD' });
    expect(shareRes.status).toBe(201);
    const shareId = shareRes.body.share._id;

    // Bob accesses successfully before revocation
    const viewBefore = await userB.agent.get(`/api/documents/${docId}/view`);
    expect(viewBefore.status).toBe(200);
    const dlBefore = await userB.agent.get(`/api/documents/${docId}/download`);
    expect(dlBefore.status).toBe(200);

    // Owner revokes access immediately
    const revokeRes = await userA.agent
      .delete(`/api/documents/${docId}/shares/${shareId}`)
      .set('X-CSRF-Token', userA.csrfToken);
    expect(revokeRes.status).toBe(200);

    // Bob retries the exact same document ID and endpoints -> all denied immediately
    const metaAfter = await userB.agent.get(`/api/documents/${docId}`);
    expect(metaAfter.status).toBe(403);

    const viewAfter = await userB.agent.get(`/api/documents/${docId}/view`);
    expect(viewAfter.status).toBe(403);

    const dlAfter = await userB.agent.get(`/api/documents/${docId}/download`);
    expect(dlAfter.status).toBe(403);
  });

  it('G3: VIEW allows preview only; DOWNLOAD allows preview & download; unauthenticated denied', async () => {
    const owner = await registerAndLoginAgent(app, {
      name: 'Owner',
      email: 'owner@trustvault.test'
    });
    const viewer = await registerAndLoginAgent(app, {
      name: 'Viewer',
      email: 'viewer@trustvault.test'
    });
    const downloader = await registerAndLoginAgent(app, {
      name: 'Downloader',
      email: 'downloader@trustvault.test'
    });

    const uploadRes = await owner.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', owner.csrfToken)
      .attach('file', buildSamplePdfBuffer('Strict Permission Content'), {
        filename: 'policy.pdf',
        contentType: 'application/pdf'
      });
    const docId = uploadRes.body.document._id;

    await owner.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ recipientEmail: 'viewer@trustvault.test', permission: 'VIEW' });

    await owner.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ recipientEmail: 'downloader@trustvault.test', permission: 'DOWNLOAD' });

    // VIEW user can preview, cannot download
    const viewerView = await viewer.agent.get(`/api/documents/${docId}/view`);
    expect(viewerView.status).toBe(200);
    expect(viewerView.headers['content-disposition']).toMatch(/^inline;/);

    const viewerDl = await viewer.agent.get(`/api/documents/${docId}/download`);
    expect(viewerDl.status).toBe(403);

    // DOWNLOAD user can preview and download
    const dlView = await downloader.agent.get(`/api/documents/${docId}/view`);
    expect(dlView.status).toBe(200);

    const dlDownload = await downloader.agent.get(`/api/documents/${docId}/download`);
    expect(dlDownload.status).toBe(200);
    expect(dlDownload.headers['content-disposition']).toMatch(/^attachment;/);

    // Unauthenticated users cannot access either endpoint
    const anonView = await request(app).get(`/api/documents/${docId}/view`);
    expect(anonView.status).toBe(401);

    const anonDl = await request(app).get(`/api/documents/${docId}/download`);
    expect(anonDl.status).toBe(401);
  });

  it('G4: Non-owner cannot share, revoke, or delete another user document; cannot self-register as admin', async () => {
    const alice = await registerAndLoginAgent(app, {
      name: 'Alice',
      email: 'alice@trustvault.test'
    });
    const bob = await registerAndLoginAgent(app, {
      name: 'Bob',
      email: 'bob@trustvault.test'
    });
    const charlie = await registerAndLoginAgent(app, {
      name: 'Charlie',
      email: 'charlie@trustvault.test'
    });

    const uploadRes = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSamplePdfBuffer('Alice Asset'), {
        filename: 'alice-asset.pdf',
        contentType: 'application/pdf'
      });
    const docId = uploadRes.body.document._id;

    // Alice shares with Bob so Bob even knows the doc exists
    const shareRes = await alice.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientEmail: 'bob@trustvault.test', permission: 'DOWNLOAD' });
    const shareId = shareRes.body.share._id;

    // Bob tries to re-share Alice's document with Charlie
    const bobShare = await bob.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', bob.csrfToken)
      .send({ recipientEmail: 'charlie@trustvault.test', permission: 'VIEW' });
    expect(bobShare.status).toBe(403);

    // Bob tries to list or revoke shares on Alice's document
    const bobListShares = await bob.agent.get(`/api/documents/${docId}/shares`);
    expect(bobListShares.status).toBe(403);

    const bobRevoke = await bob.agent
      .delete(`/api/documents/${docId}/shares/${shareId}`)
      .set('X-CSRF-Token', bob.csrfToken);
    expect(bobRevoke.status).toBe(403);

    // Share must still be active
    const shareInDb = await Share.findById(shareId);
    expect(shareInDb.status).toBe('ACTIVE');

    // Bob tries to delete Alice's document
    const bobDelete = await bob.agent
      .delete(`/api/documents/${docId}`)
      .set('X-CSRF-Token', bob.csrfToken);
    expect(bobDelete.status).toBe(403);

    // Ordinary user cannot self-register as admin
    const adminRegAttempt = await request(app).post('/api/auth/register').send({
      name: 'Evil Escalator',
      email: 'evil@trustvault.test',
      password: 'StrongPassword!123',
      role: 'admin'
    });
    expect(adminRegAttempt.status).toBe(403);
    const evilUser = await User.findOne({ email: 'evil@trustvault.test' });
    expect(evilUser).toBeNull();
  });

  it('G5: Exactly one audit record per action, immutable API/DB, tampering fails verification', async () => {
    const admin = await createAdminAgent(app);
    const alice = await registerAndLoginAgent(app, {
      name: 'Alice',
      email: 'alice@trustvault.test'
    });
    const bob = await registerAndLoginAgent(app, {
      name: 'Bob',
      email: 'bob@trustvault.test'
    });

    // Explicit login for Alice to verify LOGIN audit event
    const aliceLogin = await alice.agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ email: 'alice@trustvault.test', password: 'StrongPassword!123' });
    expect(aliceLogin.status).toBe(200);
    const freshCsrf = aliceLogin.body.csrfToken;

    // 1x UPLOAD
    const uploadRes = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', freshCsrf)
      .attach('file', buildSamplePdfBuffer('Audit Verified Doc'), {
        filename: 'audit-doc.pdf',
        contentType: 'application/pdf'
      });
    const docId = uploadRes.body.document._id;

    // 1x SHARE
    const shareRes = await alice.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', freshCsrf)
      .send({ recipientEmail: 'bob@trustvault.test', permission: 'DOWNLOAD' });
    const shareId = shareRes.body.share._id;

    // 1x VIEW & 1x DOWNLOAD by Bob
    await bob.agent.get(`/api/documents/${docId}/view`).expect(200);
    await bob.agent.get(`/api/documents/${docId}/download`).expect(200);

    // 1x REVOKE
    await alice.agent
      .delete(`/api/documents/${docId}/shares/${shareId}`)
      .set('X-CSRF-Token', freshCsrf)
      .expect(200);

    // Verify exact counts (1 each for Alice's login + doc operations)
    const loginCount = await AuditLog.countDocuments({ actorId: alice.user._id, action: 'LOGIN', result: 'SUCCESS' });
    const uploadCount = await AuditLog.countDocuments({ documentId: docId, action: 'UPLOAD', result: 'SUCCESS' });
    const shareCount = await AuditLog.countDocuments({ documentId: docId, action: 'SHARE', result: 'SUCCESS' });
    const viewCount = await AuditLog.countDocuments({ documentId: docId, action: 'VIEW', result: 'SUCCESS' });
    const downloadCount = await AuditLog.countDocuments({ documentId: docId, action: 'DOWNLOAD', result: 'SUCCESS' });
    const revokeCount = await AuditLog.countDocuments({ documentId: docId, action: 'REVOKE', result: 'SUCCESS' });

    expect(loginCount).toBe(1);
    expect(uploadCount).toBe(1);
    expect(shareCount).toBe(1);
    expect(viewCount).toBe(1);
    expect(downloadCount).toBe(1);
    expect(revokeCount).toBe(1);

    // Audit records cannot be modified or deleted via application APIs
    const delApiRes = await admin.agent
      .delete('/api/admin/audit')
      .set('X-CSRF-Token', admin.csrfToken);
    expect(delApiRes.status).toBe(404);

    // Mongoose model-level immutability hook prevents updateOne/deleteOne
    await expect(AuditLog.updateOne({ sequence: 1 }, { $set: { action: 'VIEW' } })).rejects.toThrow(
      /append-only/i
    );
    await expect(AuditLog.deleteOne({ sequence: 1 })).rejects.toThrow(/append-only/i);

    // Chain verifies cleanly before tampering
    const verifyOkRes = await admin.agent
      .post('/api/admin/audit/verify')
      .set('X-CSRF-Token', admin.csrfToken);
    expect(verifyOkRes.status).toBe(200);
    expect(verifyOkRes.body.verification.valid).toBe(true);

    // Simulate direct raw database tampering (bypassing Mongoose hooks)
    const targetEntry = await AuditLog.findOne({ action: 'SHARE' }).lean();
    await AuditLog.collection.updateOne(
      { _id: targetEntry._id },
      { $set: { 'metadata.permission': 'VIEW' } }
    );

    const verifyTamperedRes = await admin.agent
      .post('/api/admin/audit/verify')
      .set('X-CSRF-Token', admin.csrfToken);
    expect(verifyTamperedRes.status).toBe(200);
    expect(verifyTamperedRes.body.verification.valid).toBe(false);
    expect(verifyTamperedRes.body.verification.brokenAtSequence).toBe(targetEntry.sequence);
    expect(verifyTamperedRes.body.verification.reason).toMatch(/tampered|hash mismatch/i);

    // Also verify direct service helper detects missing entry
    const directCheck = await verifyAuditChain();
    expect(directCheck.valid).toBe(false);
  });
});
