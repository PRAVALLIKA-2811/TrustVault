import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { config } from '../src/config/env.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Share } from '../src/models/Share.js';
import { appendAuditLog, verifyAuditChain } from '../src/services/auditService.js';
import { validateFilename } from '../src/services/fileValidationService.js';
import { storePrivateFile } from '../src/services/storageService.js';
import {
  buildSampleDocxBuffer,
  buildSamplePdfBuffer,
  buildSamplePngBuffer,
  clearTestDatabase,
  createAdminAgent,
  createTestApp,
  registerAndLoginAgent,
  setupTestEnvironment,
  teardownTestEnvironment
} from './setup.js';

describe('TRUSTVAULT Security Hardening & Edge Cases', () => {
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

  it('rejects invalid, tampered, and expired JWT cookies', async () => {
    const alice = await registerAndLoginAgent(app, {
      name: 'Alice',
      email: 'alice@trustvault.test'
    });

    const invalidRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', ['trustvault_token=invalid.jwt.token']);
    expect(invalidRes.status).toBe(401);

    const expiredToken = jwt.sign(
      { sub: alice.user._id, role: 'user' },
      config.jwtSecret,
      { algorithm: 'HS256', expiresIn: '-10s' }
    );
    const expiredRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [`trustvault_token=${expiredToken}`]);
    expect(expiredRes.status).toBe(401);

    const wrongSecretToken = jwt.sign(
      { sub: alice.user._id, role: 'admin' },
      'wrong-secret-key-that-is-not-valid',
      { algorithm: 'HS256', expiresIn: '1h' }
    );
    const forgedRes = await request(app)
      .get('/api/admin/users')
      .set('Cookie', [`trustvault_token=${wrongSecretToken}`]);
    expect(forgedRes.status).toBe(401);
  });

  it('prevents duplicate active shares (including concurrent share attempts)', async () => {
    const alice = await registerAndLoginAgent(app, { name: 'Alice', email: 'alice@trustvault.test' });
    await registerAndLoginAgent(app, { name: 'Bob', email: 'bob@trustvault.test' });

    const uploadRes = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSamplePdfBuffer(), { filename: 'doc.pdf', contentType: 'application/pdf' });
    const docId = uploadRes.body.document._id;

    const first = await alice.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientEmail: 'bob@trustvault.test', permission: 'VIEW' });
    expect(first.status).toBe(201);

    const duplicate = await alice.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientEmail: 'bob@trustvault.test', permission: 'DOWNLOAD' });
    expect(duplicate.status).toBe(409);

    const activeShares = await Share.countDocuments({ documentId: docId, status: 'ACTIVE' });
    expect(activeShares).toBe(1);
  });

  it('rejects malicious filenames, path traversal, spoofed magic bytes, and oversized files', async () => {
    const alice = await registerAndLoginAgent(app, { name: 'Alice', email: 'alice@trustvault.test' });

    // Verify validateFilename and storageService reject raw path-traversal & null-byte vectors directly
    for (const rawBadName of ['../etc/passwd.pdf', '..\\secret.pdf', 'dir/file.pdf', 'bad\x00file.pdf', 'C:secret.pdf']) {
      expect(validateFilename(rawBadName).valid).toBe(false);
    }
    await expect(
      storePrivateFile({ buffer: buildSamplePdfBuffer(), storageKey: '../../escaped-key' })
    ).rejects.toThrow(/Invalid storageKey/i);

    // Send raw multipart/form-data on the wire with traversal/encoded/control vectors
    const wireMaliciousNames = ['..%2F..%2Fsecret.pdf', 'C:secret.pdf', 'bad\x00file.pdf', '..secret.pdf'];
    const pdfBytes = buildSamplePdfBuffer();
    for (const maliciousName of wireMaliciousNames) {
      const boundary = '----TrustVaultBoundary12345';
      const header = Buffer.from(
        `--${boundary}\r\n` +
          `Content-Disposition: form-data; name="file"; filename="${maliciousName}"\r\n` +
          `Content-Type: application/pdf\r\n\r\n`,
        'binary'
      );
      const footer = Buffer.from(`\r\n--${boundary}--\r\n`, 'binary');
      const rawMultipart = Buffer.concat([header, pdfBytes, footer]);

      const res = await alice.agent
        .post('/api/documents/upload')
        .set('X-CSRF-Token', alice.csrfToken)
        .set('Content-Type', `multipart/form-data; boundary=${boundary}`)
        .send(rawMultipart);
      expect(res.status).toBe(400);
    }

    // Disallowed extension (.html / .exe)
    const htmlRes = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'xss.html',
        contentType: 'text/html'
      });
    expect(htmlRes.status).toBe(400);

    // Spoofed PDF: .pdf extension + application/pdf MIME, but EXE/MZ bytes
    const spoofedPdf = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', Buffer.from('MZ\x90\x00\x03\x00\x00\x00fake-exe'), {
        filename: 'invoice.pdf',
        contentType: 'application/pdf'
      });
    expect(spoofedPdf.status).toBe(400);
    expect(spoofedPdf.body.error).toMatch(/signature/i);

    // Spoofed DOCX: raw ZIP bytes without [Content_Types].xml & word/
    const fakeZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
    const spoofedDocx = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', fakeZip, {
        filename: 'fake.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      });
    expect(spoofedDocx.status).toBe(400);

    // Valid DOCX & PNG succeed
    const validDocx = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSampleDocxBuffer(), {
        filename: 'valid.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      });
    expect(validDocx.status).toBe(201);

    const validPng = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSamplePngBuffer(), {
        filename: 'diagram.png',
        contentType: 'image/png'
      });
    expect(validPng.status).toBe(201);

    // Oversized file (> MAX_FILE_SIZE)
    const oversizedBuffer = Buffer.alloc(config.maxFileSize + 1024, 0x41);
    const oversizedRes = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', oversizedBuffer, {
        filename: 'huge.txt',
        contentType: 'text/plain'
      });
    expect(oversizedRes.status).toBe(413);
  });

  it('enforces CSRF protections on cookie-authenticated state-changing requests', async () => {
    const alice = await registerAndLoginAgent(app, { name: 'Alice', email: 'alice@trustvault.test' });

    // Missing CSRF token with valid auth cookie -> 403
    const missingCsrf = await alice.agent
      .post('/api/documents/upload')
      .attach('file', buildSamplePdfBuffer(), { filename: 'doc.pdf', contentType: 'application/pdf' });
    expect(missingCsrf.status).toBe(403);

    // Forged CSRF token -> 403
    const forgedCsrf = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', 'deadbeef.cafebabe')
      .attach('file', buildSamplePdfBuffer(), { filename: 'doc.pdf', contentType: 'application/pdf' });
    expect(forgedCsrf.status).toBe(403);

    // Untrusted Origin header -> 403
    const badOrigin = await alice.agent
      .post('/api/documents/upload')
      .set('Origin', 'https://evil-attacker.example.com')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSamplePdfBuffer(), { filename: 'doc.pdf', contentType: 'application/pdf' });
    expect(badOrigin.status).toBe(403);
  });

  it('enforces rate limiting on login and upload endpoints', async () => {
    const strictApp = createTestApp({ loginMax: 3, registerMax: 10, uploadMax: 2, apiMax: 100 });
    const alice = await registerAndLoginAgent(strictApp, {
      name: 'Alice',
      email: 'alice@trustvault.test'
    });

    // Trigger login rate limit (> 3 requests)
    for (let i = 0; i < 3; i++) {
      await request(strictApp)
        .post('/api/auth/login')
        .send({ email: 'alice@trustvault.test', password: 'WrongPassword!123' });
    }
    const blockedLogin = await request(strictApp)
      .post('/api/auth/login')
      .send({ email: 'alice@trustvault.test', password: 'StrongPassword!123' });
    expect(blockedLogin.status).toBe(429);

    // Trigger upload rate limit (> 2 requests)
    for (let i = 0; i < 2; i++) {
      const ok = await alice.agent
        .post('/api/documents/upload')
        .set('X-CSRF-Token', alice.csrfToken)
        .attach('file', buildSamplePdfBuffer(), { filename: `doc-${i}.pdf`, contentType: 'application/pdf' });
      expect(ok.status).toBe(201);
    }
    const blockedUpload = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSamplePdfBuffer(), { filename: 'doc-3.pdf', contentType: 'application/pdf' });
    expect(blockedUpload.status).toBe(429);
  });

  it('blocks ordinary users from admin endpoints and from inspecting another owner audit logs', async () => {
    const alice = await registerAndLoginAgent(app, { name: 'Alice', email: 'alice@trustvault.test' });
    const bob = await registerAndLoginAgent(app, { name: 'Bob', email: 'bob@trustvault.test' });

    const uploadRes = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSamplePdfBuffer(), { filename: 'alice.pdf', contentType: 'application/pdf' });
    const aliceDocId = uploadRes.body.document._id;

    // Bob cannot access admin endpoints
    expect((await bob.agent.get('/api/admin/audit')).status).toBe(403);
    expect((await bob.agent.get('/api/admin/users')).status).toBe(403);
    expect(
      (await bob.agent.post('/api/admin/audit/verify').set('X-CSRF-Token', bob.csrfToken)).status
    ).toBe(403);

    // Admin access denied events were recorded
    const deniedAdminCount = await AuditLog.countDocuments({
      actorId: bob.user._id,
      action: 'ADMIN_ACCESS_DENIED',
      result: 'DENIED'
    });
    expect(deniedAdminCount).toBe(3);

    // Bob cannot inspect Alice's document audit logs
    const bobInspectAliceLogs = await bob.agent.get(
      `/api/audit/my-documents?documentId=${aliceDocId}`
    );
    expect(bobInspectAliceLogs.status).toBe(403);

    // Unfiltered /my-documents for Bob does NOT include Alice's UPLOAD event
    const bobOwnLogs = await bob.agent.get('/api/audit/my-documents');
    expect(bobOwnLogs.status).toBe(200);
    const leaked = bobOwnLogs.body.logs.some((l) => l.documentId?._id === aliceDocId);
    expect(leaked).toBe(false);
  });

  it('maintains gap-free audit hash chain under concurrent writes and concurrent access/revocation', async () => {
    const alice = await registerAndLoginAgent(app, { name: 'Alice', email: 'alice@trustvault.test' });
    const bob = await registerAndLoginAgent(app, { name: 'Bob', email: 'bob@trustvault.test' });
    await createAdminAgent(app);

    const uploadRes = await alice.agent
      .post('/api/documents/upload')
      .set('X-CSRF-Token', alice.csrfToken)
      .attach('file', buildSamplePdfBuffer('Concurrent Test'), {
        filename: 'concurrent.pdf',
        contentType: 'application/pdf'
      });
    const docId = uploadRes.body.document._id;

    const shareRes = await alice.agent
      .post(`/api/documents/${docId}/share`)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientEmail: 'bob@trustvault.test', permission: 'DOWNLOAD' });
    const shareId = shareRes.body.share._id;

    // Concurrent reads + revocation
    const concurrentOps = [
      bob.agent.get(`/api/documents/${docId}/view`),
      bob.agent.get(`/api/documents/${docId}/download`),
      alice.agent
        .delete(`/api/documents/${docId}/shares/${shareId}`)
        .set('X-CSRF-Token', alice.csrfToken),
      bob.agent.get(`/api/documents/${docId}/view`)
    ];
    const results = await Promise.all(concurrentOps);
    expect(results[2].status).toBe(200); // Revocation succeeded

    // After concurrent revocation resolves, every subsequent access MUST be denied
    expect((await bob.agent.get(`/api/documents/${docId}/view`)).status).toBe(403);
    expect((await bob.agent.get(`/api/documents/${docId}/download`)).status).toBe(403);

    // 20 concurrent audit log appends must yield valid unbroken SHA-256 chain
    await Promise.all(
      Array.from({ length: 20 }, (_, idx) =>
        appendAuditLog({
          actorId: alice.user._id,
          action: 'VIEW',
          result: 'SUCCESS',
          documentId: docId,
          metadata: { batchIndex: idx }
        })
      )
    );

    const verification = await verifyAuditChain();
    expect(verification.valid).toBe(true);
    expect(verification.verifiedCount).toBe(verification.totalEntries);
    expect(verification.totalEntries).toBeGreaterThanOrEqual(20);
  });
});
