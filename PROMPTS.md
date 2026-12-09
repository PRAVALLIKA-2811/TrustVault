# TRUSTVAULT Development & Security Engineering Log (`PROMPTS.md`)

This document records the actual phased build instructions, security bugs/edge cases discovered during automated testing, manual corrections applied, and verified test evidence from building TRUSTVAULT.

---

## 1. Core Prompt & Phased Execution

- **Primary Specification Prompt**: Build **TRUSTVAULT — Secure Document Sharing System** using React (Vite + Tailwind CSS + Lucide + Axios), Node.js/Express, MongoDB Atlas/Mongoose, bcrypt + HttpOnly JWT cookies + CSRF protection, private non-public file storage (local dev / Cloudinary authenticated prod), tamper-evident SHA-256 hash-chained `AuditLog`, and Vitest + Supertest security verification gates (`G1`–`G5`).
- **Execution Sequence**:
  1. **Phase 1**: Workspace inspection, `.gitignore`, `.env.example`, environment validation (`env.js`), Mongoose schemas (`User`, `Document`, `Share`, `AuditLog`) with partial unique and sequence indexes.
  2. **Phase 2**: Authentication (`bcrypt`, HS256 JWT in `HttpOnly` cookies, DB user verification on every request, self-registration admin rejection, signed double-submit CSRF, per-app rate limiters).
  3. **Phase 3**: File upload validation (`validateFilename`, MIME & magic-byte signatures, OpenXML DOCX ZIP structure verification, server-generated UUID `storageKey`, `local`/`cloudinary` private storage adapter).
  4. **Phase 4–5**: Centralized live DB authorization (`authorizeDocumentAccess`), `VIEW` vs `DOWNLOAD` enforcement, atomic share revocation, authenticated proxy streaming (`no-store`, `Content-Security-Policy: sandbox`).
  5. **Phase 6**: Serialized SHA-256 hash-chained `AuditLog` append service + `verifyAuditChain()`, owner-scoped and admin audit/user/dashboard endpoints.
  6. **Phase 7**: Dark-theme React SaaS frontend (`#101412`, `#171C19`, `#202722`, `#B7E34A`, `#F5F7F2`) with responsive sidebar, in-memory CSRF handling, blob preview modal, sharing & instant revocation UI, audit trail, and admin verification console.
  7. **Phase 8–9**: Automated security test execution, bug fixes, and documentation (`README.md`, `THREATS.md`, `PROMPTS.md`, `render.yaml`, `vercel.json`).

---

## 2. Issues & Insecure Behaviors Detected During Development and Testing

### Issue 1: Deprecated `multer@1.x` Security Advisories
- **Detection**: During `npm install` in `backend/`, npm reported `multer@1.4.5-lts.2` had known vulnerabilities patched in `multer@2.x`.
- **Correction**: Upgraded `multer` to `^2.0.1` (`backend/package.json`) and verified uploads, size limits (`413`), and multipart handling pass all tests.

### Issue 2: Untrusted CORS `Origin` Returning HTTP 500 Instead of HTTP 403
- **Detection**: During the first run of `backend/tests/securityHardening.test.js` (`enforces CSRF protections on cookie-authenticated state-changing requests`), sending a request with `Origin: https://evil-attacker.example.com` returned `500` instead of `403`.
- **Root Cause**: The `cors` origin callback in `backend/src/app.js` passed a generic `new Error('CORS policy: origin not allowed.')`, which `errorHandler` treated as an unhandled 500 error.
- **Correction**: Replaced it with `new AppError(403, 'CORS policy: origin not allowed.', 'CORS_FORBIDDEN')` in `backend/src/app.js`, ensuring untrusted cross-origin requests deterministically fail with `403 Forbidden`.

### Issue 3: Client-Side Multipart Filename Stripping Masking Traversal Tests & Null-Byte Parser 500s
- **Detection**: When `securityHardening.test.js` used Supertest's `.attach(..., { filename: '../etc/passwd.pdf' })`, the test unexpectedly returned `201`! Inspecting `form-data` revealed that `form-data` strips directory prefixes (`passwd.pdf`) before sending over the wire, and `busboy` inside `multer` also applies `basename()` on slashes while throwing a raw `Error` (producing HTTP `500`) when null bytes appear in multipart headers.
- **Correction**:
  1. Added URL-encoded traversal checks (`/%2f|%5c|%00/i`) to `validateFilename` in `backend/src/services/fileValidationService.js`.
  2. Wrapped `upload.single('file')` in `backend/src/routes/documentRoutes.js` so malformed multipart parser errors (like null-byte headers) map cleanly to `AppError(400, ...)` instead of leaking `500`.
  3. Updated `securityHardening.test.js` to test **both** raw wire `multipart/form-data` payloads (`..%2F..%2Fsecret.pdf`, `C:secret.pdf`, `bad\x00file.pdf`, `..secret.pdf`) **and** direct unit calls to `validateFilename()` and `storePrivateFile()` with `../etc/passwd.pdf`, `..\\secret.pdf`, and `../../escaped-key`.

### Issue 4: Cross-Origin CSRF Cookie Readability (`Vercel` + `Render`)
- **Detection**: Standard double-submit CSRF patterns expect frontend JavaScript to read a `XSRF-TOKEN` cookie via `document.cookie`, which fails when frontend (`vercel.app`) and backend (`onrender.com`) are on different domains.
- **Correction**: Implemented an HMAC-SHA256 signed double-submit CSRF design in `backend/src/middleware/csrf.js` (`HttpOnly` `trustvault_csrf` nonce cookie paired with an in-memory `csrfToken` returned via `/api/auth/csrf-token`, `/login`, `/register`, and `/me`) and stored strictly in React/Axios memory (`frontend/src/api/client.js`)—never in `localStorage`.

### Issue 5: Audit Hash Chain Serialization Across Standalone & Replica-Set MongoDB
- **Detection**: Multi-document Mongoose transactions fail on standalone MongoDB instances (such as default `mongodb-memory-server`), whereas unserialized `findOne` + `create` causes duplicate `sequence` races under concurrent load.
- **Correction**: Implemented an in-process async mutex queue paired with a unique `sequence` index and `E11000` retry loop in `backend/src/services/auditService.js`, plus canonical JSON key sorting (`canonicalizeValue` + JSON round-trip for `metadata`) so read-back fields hash identically.

---

## 3. Verified Test & Build Evidence

### Backend Security & Integration Suite (`backend/npm.cmd test`)
Executed after final backend edits using Vitest `v2.1.9`, Supertest, and `mongodb-memory-server`:
- `tests/securityGates.test.js`: **5/5 passed** (`G1`, `G2`, `G3`, `G4`, `G5`)
- `tests/securityHardening.test.js`: **7/7 passed** (JWT tampering/expiry, duplicate active shares, path traversal + spoofed magic bytes + oversized uploads, CSRF token & Origin checks, login/upload rate limiting, unauthorized admin/audit access, 20x concurrent audit appends & concurrent access/revocation)
- `tests/endpointsAndFlows.test.js`: **3/3 passed** (`LOGIN_DENIED` & `LOGOUT` session clearing, `ownerId` spoofing defense + storage cleanup on delete + dashboard stats, deleted audit entry discontinuity detection)
- **Total**: `3 passed (3)` test files, `15 passed (15)` tests.

### Frontend Production Build (`frontend/npm.cmd run build`)
Executed with Vite `v7.3.8`:
- `1659 modules transformed`, built `dist/index.html`, `dist/assets/*.css`, and `dist/assets/*.js` cleanly with exit code `0`.
