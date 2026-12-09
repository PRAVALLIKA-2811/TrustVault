# TRUSTVAULT Threat Model (`THREATS.md`)

## 1. Protected Assets

1. **Private Uploaded Documents**: Confidentiality and integrity of user-uploaded PDF, DOCX, TXT, and image files.
2. **Authorization & Sharing State**: Integrity of `Document.ownerId` and `Share` records (`VIEW` / `DOWNLOAD`, `ACTIVE` / `REVOKED`).
3. **User Credentials & Sessions**: Passwords (`bcrypt`), JWT signing secret (`JWT_SECRET`), CSRF secret (`COOKIE_SECRET`), and active HttpOnly session cookies.
4. **Tamper-Evident Audit Trail**: Chronological completeness and cryptographic integrity of `AuditLog` entries.
5. **Private Storage Infrastructure**: Server-side file paths and Cloudinary authenticated credentials.

---

## 2. Threat Analysis, Mitigations & Test Evidence

### T1: Insecure Direct Object Reference (IDOR) & Unauthorized Document Access
- **Threat**: An authenticated attacker guesses or obtains a MongoDB `ObjectId` for another user's private document and calls `GET /api/documents/:id`, `/view`, `/download`, `/shares`, or `DELETE /api/documents/:id`.
- **Mitigation**:
  - Every document route invokes `authorizeDocumentAccess({ userId, documentId, action })` in [`backend/src/services/authorizationService.js`](backend/src/services/authorizationService.js).
  - Ownership (`document.ownerId === req.user._id`) or an `ACTIVE` `Share` matching `(documentId, recipientId)` is queried directly from MongoDB.
  - Denied responses return generic `403` / `404` payloads without disclosing `originalName`, `ownerId`, `size`, or `storageKey`.
  - Denied attempts are recorded in `AuditLog` (`ACCESS_DENIED`).
- **Automated Test Proof**:
  - `securityGates.test.js` → **G1** (User B denied metadata, `/view`, `/download` with zero metadata leakage) and **G4** (User B denied share, list shares, revoke, delete).

### T2: Privilege Escalation (Vertical & Horizontal)
- **Threat**: An ordinary user supplies `"role": "admin"` during registration, attempts to access `/api/admin/*`, or tries to spoof `ownerId` in `POST /api/documents/:id/share`.
- **Mitigation**:
  - `POST /api/auth/register` explicitly rejects `role !== undefined && role !== 'user'` with `403` and hardcodes `role: 'user'`.
  - `requireAuth` loads the authoritative `User` record from MongoDB on every request rather than trusting JWT role claims alone.
  - `requireAdmin` verifies `req.user.role === 'admin'` server-side and logs `ADMIN_ACCESS_DENIED` on violations.
  - `shareDocument` derives `ownerId` strictly from the verified `Document` record, ignoring client-supplied `ownerId`.
  - Initial admins are provisioned only via the CLI script [`backend/src/scripts/seedAdmin.js`](backend/src/scripts/seedAdmin.js).
- **Automated Test Proof**:
  - `securityGates.test.js` → **G4** (`role: 'admin'` registration rejected with `403`).
  - `securityHardening.test.js` → unauthorized admin endpoint access returns `403` and logs `ADMIN_ACCESS_DENIED`; forged JWT with `role: 'admin'` rejected with `401`.
  - `endpointsAndFlows.test.js` → spoofed `ownerId` in `/share` body ignored.

### T3: Permission Bypass (`VIEW` vs `DOWNLOAD`)
- **Threat**: A user with `VIEW` permission attempts to call `GET /api/documents/:id/download` directly via curl/API or bypass hidden UI buttons.
- **Mitigation**:
  - `authorizeDocumentAccess` checks `if (action === 'DOWNLOAD' && share.permission !== 'DOWNLOAD')` and rejects with `403`.
  - `/view` sets `Content-Disposition: inline`, `Cache-Control: no-store`, and `Content-Security-Policy: default-src 'none'; sandbox`.
- **Automated Test Proof**:
  - `securityGates.test.js` → **G3** (`VIEW` user succeeds on `/view` with `inline`, fails on `/download` with `403`; `DOWNLOAD` user succeeds on both; unauthenticated gets `401`).

### T4: Stale Links & Delayed Access Revocation
- **Threat**: After an owner revokes access, a former recipient replays the previous document URL, share ID, or cached session to continue viewing or downloading the file.
- **Mitigation**:
  - TRUSTVAULT never issues long-lived signed storage URLs, never embeds document permissions in JWTs, and never exposes raw storage keys.
  - `revokeShare` atomically transitions `Share.status` from `ACTIVE` to `REVOKED` via `findOneAndUpdate`.
  - Every subsequent `/view`, `/download`, or metadata request queries MongoDB for `status: 'ACTIVE'` and fails immediately upon revocation.
- **Automated Test Proof**:
  - `securityGates.test.js` → **G2** (User B succeeds before revocation, all subsequent metadata/view/download calls fail immediately with `403`).
  - `securityHardening.test.js` → concurrent view/download + revoke test proves post-revocation calls fail immediately.

### T5: Session Theft & Cross-Site Request Forgery (CSRF)
- **Threat**: XSS steals tokens from `localStorage`, or a malicious third-party website triggers authenticated state-changing requests (`upload`, `share`, `revoke`, `delete`) using the user's session cookie.
- **Mitigation**:
  - Session JWTs are stored strictly in `HttpOnly` cookies (`SameSite=None; Secure` in production, `SameSite=Lax` in local dev) and never written to `localStorage`.
  - `csrfProtection` in [`backend/src/middleware/csrf.js`](backend/src/middleware/csrf.js) enforces strict `Origin` header validation (returning `403` on untrusted origins) and verifies an HMAC-SHA256 signed double-submit token (`X-CSRF-Token` matched against the `HttpOnly` `trustvault_csrf` cookie via `crypto.timingSafeEqual`).
- **Automated Test Proof**:
  - `securityHardening.test.js` → tests rejecting missing `X-CSRF-Token`, forged `X-CSRF-Token`, untrusted `Origin`, and invalid/expired JWT cookies.

### T6: Malicious File Uploads (Path Traversal, Spoofed Extensions, Stored XSS, DoS)
- **Threat**: Attackers upload executables renamed to `.pdf`, HTML/SVG payloads to trigger stored XSS, malformed ZIPs as `.docx`, oversized files, or `../` filenames to overwrite server files.
- **Mitigation**:
  - [`backend/src/services/fileValidationService.js`](backend/src/services/fileValidationService.js) rejects path separators, `..`, `%2f`/`%5c`/`%00`, control chars, non-allowlisted extensions/MIMEs, and validates actual file magic bytes (including inspecting DOCX OpenXML entries `[Content_Types].xml` and `word/`). SVG and HTML are strictly disallowed.
  - Storage keys are server-generated UUIDs (`generateStorageKey()`), and local dev storage verifies canonicalized paths remain inside `localStorageDir`.
  - `multer` enforces `MAX_FILE_SIZE` (`413` on overflow) and `uploadRateLimiter` bounds upload velocity.
- **Automated Test Proof**:
  - `securityHardening.test.js` → tests path traversal rejection, `.html` rejection, `MZ`/EXE masquerading as `.pdf`, raw ZIP masquerading as `.docx`, and oversized file rejection (`413`).

### T7: Audit Log Tampering & Log Forgery
- **Threat**: An attacker or compromised application endpoint deletes, alters, or reorders `AuditLog` entries to hide unauthorized activity, or concurrent requests fork the hash chain.
- **Mitigation**:
  - `AuditLog` exposes zero update/delete API endpoints (`404`) and attaches Mongoose pre-hooks blocking `updateOne`, `updateMany`, `findOneAndUpdate`, `deleteOne`, `deleteMany`, and `findOneAndDelete`.
  - Every entry computes a deterministic canonical SHA-256 `entryHash` binding `sequence`, `actorId`, `action`, `result`, `documentId`, `targetUserId`, `timestamp`, `metadata`, and `previousHash`.
  - `appendAuditLog` uses an in-process async mutex paired with a unique `sequence` index and retry loop to keep the chain gap-free under concurrent load.
  - `verifyAuditChain()` (`POST /api/admin/audit/verify`) validates sequence continuity, `previousHash` linkage, and SHA-256 recomputation.
- **Automated Test Proof**:
  - `securityGates.test.js` → **G5** (1 audit record per successful action; `DELETE /api/admin/audit` returns `404`; Mongoose mutation hooks reject; raw MongoDB field modification fails verification).
  - `endpointsAndFlows.test.js` → direct collection deletion detected as sequence discontinuity.
  - `securityHardening.test.js` → 20 concurrent `appendAuditLog` calls verify cleanly.

### T8: Race Conditions (Duplicate Shares & Concurrent Access/Revocation)
- **Threat**: Rapid parallel requests create duplicate active shares or allow post-revocation leakage.
- **Mitigation**:
  - Partial unique index `{ documentId: 1, recipientId: 1 }` (`status: 'ACTIVE'`) enforces uniqueness atomically at MongoDB level (`E11000` → `409 Conflict`).
  - `revokeShare` uses atomic `findOneAndUpdate` transitioning `status: 'ACTIVE'` → `'REVOKED'`.
- **Automated Test Proof**:
  - `securityHardening.test.js` → duplicate share rejection (`409`) and concurrent view/download/revoke consistency test.

---

## 3. Residual Risks & Architectural Limitations

1. **Hash-Chained Audit Log vs. Unrestricted Database Administrator**:
   - **Limitation**: If a malicious insider or attacker compromises the MongoDB Atlas root/admin credentials with unrestricted `update` and `delete` privileges, they can rewrite or truncate the entire `AuditLog` collection and recompute every subsequent `entryHash` from genesis to tip so `verifyAuditChain()` still reports `valid: true`.
   - **Mitigations & Future Improvements**:
     - Configure a least-privilege MongoDB Atlas database role for the Node.js application allowing only `insert` and `find` on `auditlogs`.
     - **External Anchoring (Future Improvement)**: Periodically publish the tip `(sequence, entryHash)` to an independent, write-once external sink (e.g., AWS S3 Object Lock WORM bucket, immutable syslog/SIEM stream, or signed Merkle root anchor) so even full database replacement is detectable against the external anchor.
2. **VIEW-Only Screen Capture / Client-Side Copying**:
   - Once bytes are rendered in a user's browser for `VIEW` preview, a determined user can screenshot or inspect rendered DOM pixels. Server-side `VIEW` enforcement guarantees the raw file download endpoint cannot be invoked and prevents unauthorized offline file distribution via standard APIs, but cannot prevent analog capture.
3. **In-Memory Rate Limiter Across Multi-Instance Scaling**:
   - `express-rate-limit` uses an in-memory store per Node instance. Horizontally scaling Render beyond 1 instance should pair `express-rate-limit` with a shared Redis store.
4. **Cloudinary Server-Side Fetch Latency**:
   - Proxying large files through the backend protects private storage URLs from exposure, at the cost of backend bandwidth/memory throughput proportional to active file streams.
