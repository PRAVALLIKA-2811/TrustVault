# TRUSTVAULT — Secure Document Sharing System

TRUSTVAULT is a production-oriented, zero-trust private document sharing platform built with **React (Vite + Tailwind CSS)**, **Node.js / Express**, **MongoDB Atlas (Mongoose)**, and **private non-public object storage**.

Every security boundary—authentication, role-based access control, file signature validation, document ownership, `VIEW` vs `DOWNLOAD` permissions, immediate revocation, and tamper-evident SHA-256 audit chaining—is enforced strictly on the backend.

---

## Architecture Overview

```text
┌─────────────────────────────┐        HTTPS + HttpOnly Cookie + X-CSRF-Token        ┌──────────────────────────────────┐
│  React SPA (Vercel / Vite)  │ ───────────────────────────────────────────────────▶ │   Express API (Render / Node)    │
│  - In-memory CSRF token     │                                                      │  - Helmet, CORS, Rate Limiters   │
│  - Blob preview streaming   │ ◀─────────────────────────────────────────────────── │  - JWT Auth & DB User Lookup     │
└─────────────────────────────┘        Authenticated Binary Stream (no-store)        │  - Live MongoDB Authz Middleware │
                                                                                     └───────────────┬──────────────────┘
                                                                                                     │
                                                      ┌──────────────────────────────────────────────┴──────────────────┐
                                                      ▼                                                                 ▼
                                     ┌─────────────────────────────────┐                             ┌──────────────────────────────────┐
                                     │   MongoDB Atlas (Mongoose)      │                             │    Private Object Storage        │
                                     │  - User, Document, Share        │                             │  - Prod: Cloudinary Authenticated│
                                     │  - AuditLog (SHA-256 Chained)   │                             │  - Dev: backend/storage/private  │
                                     └─────────────────────────────────┘                             └──────────────────────────────────┘
```

### Core Security Guarantees
1. **HttpOnly Cookie Sessions + Signed Double-Submit CSRF**: JWTs are stored exclusively in `HttpOnly` cookies (never `localStorage`). State-changing requests require an HMAC-signed `X-CSRF-Token` paired with an `HttpOnly` CSRF cookie and verified `Origin`.
2. **Magic-Byte File Verification & Private Storage**: Uploads check filename traversal, extension, MIME type, binary signatures (`%PDF-`, PNG, JPEG, GIF, WEBP, DOCX OpenXML ZIP structure, UTF-8 TXT), and file size. Files use server-generated UUID storage keys and are never placed in a public directory.
3. **Server-Side Proxy Streaming**: Raw storage keys and object URLs are never returned to clients. `/view` and `/download` stream bytes through Express after querying live MongoDB permissions.
4. **Immediate Atomic Revocation**: Every request checks the `Share` collection (`status: 'ACTIVE'`). Revoking a share updates MongoDB atomically (`ACTIVE` → `REVOKED`), cutting off access on the very next request.
5. **Tamper-Evident Audit Trail**: All logins, logouts, uploads, shares, revocations, views, downloads, deletions, and denied attempts are appended via a serialized queue into a SHA-256 hash chain (`previousHash` → `entryHash`).

---

## Technology Stack

- **Frontend**: React 18, Vite 7, Tailwind CSS 3, React Router v6, Axios, Lucide React
- **Backend**: Node.js (ESM), Express 4, Mongoose 8, bcrypt, jsonwebtoken, cookie-parser, helmet, cors, express-rate-limit, multer 2, adm-zip, cloudinary
- **Database**: MongoDB Atlas
- **Testing**: Vitest, Supertest, `mongodb-memory-server`

---

## Prerequisites

- **Node.js** `>= 20.x` (verified on `v24.21.0`)
- **npm** `>= 10.x`
- **MongoDB Atlas** cluster (for development/production runtime)
- **Cloudinary** account (for persistent private authenticated storage in production)

---

## Local Setup Instructions

### 1. Clone & Install Dependencies

**Windows (PowerShell):**
```powershell
git clone <repository-url>
cd TrustVault
cd backend; npm.cmd install; cd ..
cd frontend; npm.cmd install; cd ..
```
> Note: On Windows systems where PowerShell script execution policy blocks `npm.ps1`, invoke `npm.cmd` directly.

**Linux / macOS:**
```bash
git clone <repository-url>
cd TrustVault
npm --prefix backend install
npm --prefix frontend install
```

### 2. Environment Variables

Copy `.env.example` to `backend/.env` and customize values:

```bash
# Linux / macOS
cp .env.example backend/.env
```
```powershell
# Windows PowerShell
Copy-Item .env.example backend\.env
```

Generate strong cryptographic secrets for `JWT_SECRET` and `COOKIE_SECRET`:
```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

Create `frontend/.env` for local Vite development (optional because `vite.config.js` proxies `/api` to `http://localhost:5000`, or set explicitly):
```env
VITE_API_URL=http://localhost:5000
```

| Variable | Description |
| :--- | :--- |
| `PORT` | Backend HTTP port (default `5000`) |
| `NODE_ENV` | `development`, `test`, or `production` |
| `MONGODB_URI` | MongoDB Atlas SRV connection string |
| `JWT_SECRET` | Minimum 32-char secret for HS256 session JWTs |
| `COOKIE_SECRET` | Minimum 32-char secret for signed CSRF nonces |
| `FRONTEND_URL` | Exact allowed CORS origin (no trailing slash) |
| `PRIVATE_STORAGE_PROVIDER` | `local` (dev/test) or `cloudinary` (production) |
| `PRIVATE_STORAGE_CREDENTIALS` | JSON credentials for Cloudinary authenticated storage |
| `MAX_FILE_SIZE` | Maximum upload bytes (default `10485760` = 10 MB) |
| `ADMIN_EMAIL` | Email address for initial admin seed script |

---

## MongoDB Atlas Configuration

1. Create a free or dedicated cluster in **MongoDB Atlas**.
2. Under **Network Access**, allow your backend server IPs (or Render outbound IPs).
3. Under **Database Access**, create a dedicated application user.
   - **Least-Privilege Audit Hardening (Recommended)**: Create a custom MongoDB role that grants `insert` and `find` (but **NOT** `update` or `remove`) on the `auditlogs` collection while granting standard CRUD on `users`, `documents`, and `shares`.
4. Synchronize schema indexes (including the partial unique index on active shares and unique sequence index on audit logs):
```bash
npm run sync:indexes
```

---

## Private File Storage Configuration

### Development (`PRIVATE_STORAGE_PROVIDER=local`)
- Uploaded files are stored under `backend/storage/private/<uuid-storageKey>` with mode `0600`.
- This directory is **never** mounted via `express.static` and is excluded by `.gitignore`.
- **Important**: Cloud platforms like Render use ephemeral local disks that reset on redeploy. Always use `cloudinary` (or S3-equivalent private object storage) in production.

### Production (`PRIVATE_STORAGE_PROVIDER=cloudinary`)
1. In Cloudinary Console → **Security / Settings**, ensure **Authenticated** delivery mode is enabled.
2. Set `PRIVATE_STORAGE_PROVIDER=cloudinary` and set `PRIVATE_STORAGE_CREDENTIALS`:
   ```json
   {"cloudName":"your_cloud","apiKey":"your_key","apiSecret":"your_secret","folder":"trustvault-private"}
   ```
3. TRUSTVAULT uploads assets with `type: "authenticated"` and `access_mode: "authenticated"`. When an authorized user views or downloads a file, the backend generates a 60-second signed server-to-server URL, fetches the bytes inside Node.js, and streams them to the client—never exposing the Cloudinary URL.

---

## Running Locally

Start backend (port `5000`) and frontend (port `5173`) in separate terminals:

```bash
# Terminal 1 — Backend
npm run dev:backend

# Terminal 2 — Frontend
npm run dev:frontend
```

---

## Provisioning an Administrator & Demo Accounts

Never hardcode admin credentials in source control or register admins via the public UI.

### Create Initial Admin
Set `ADMIN_EMAIL`, `ADMIN_NAME`, and `ADMIN_PASSWORD` temporarily in your shell (or `backend/.env`) and run:

```powershell
# Windows PowerShell
$env:ADMIN_EMAIL="admin@yourdomain.com"
$env:ADMIN_NAME="Security Admin"
$env:ADMIN_PASSWORD="SetYourStrongUniquePassword!1"
npm.cmd --prefix backend run seed:admin
```

```bash
# Linux / macOS
ADMIN_EMAIL="admin@yourdomain.com" \
ADMIN_NAME="Security Admin" \
ADMIN_PASSWORD="SetYourStrongUniquePassword!1" \
npm --prefix backend run seed:admin
```

### Demo User Setup
Register standard users (`Alice`, `Bob`) through the `/register` page or `POST /api/auth/register` with any strong password meeting the policy (8+ chars, uppercase, lowercase, number, special character).

---

## Running Automated Security Tests

The test suite uses **Vitest**, **Supertest**, and **`mongodb-memory-server`** (no external MongoDB daemon required):

```bash
npm test
# or inside backend/
npm.cmd test   # Windows
npm test       # Linux / macOS
```

---

## Deployment Guide (Vercel Full-Stack or Render + Vercel)

> Note: Deployment manifests (`vercel.json`, `api/index.js`, `backend/vercel.json`, `frontend/vercel.json`, `render.yaml`) are included and verified for build readiness.

### Option A: Unified Full-Stack Deployment on Vercel (Recommended for Single Project)
1. Import the repository root (`.`) in Vercel. Root `vercel.json` builds `frontend/dist` and routes `/api/*` requests to `api/index.js` (`backend/src/serverless.js`).
2. Configure **Vercel Project → Settings → Environment Variables** (`Production` and `Preview`):
   - `NODE_ENV=production`
   - `MONGODB_URI=<your MongoDB Atlas SRV URI>`
   - `JWT_SECRET=<64-byte hex secret>`
   - `COOKIE_SECRET=<64-byte hex secret>`
   - `FRONTEND_URL=https://your-project.vercel.app`
   - `PRIVATE_STORAGE_PROVIDER=cloudinary`
   - `PRIVATE_STORAGE_CREDENTIALS={"cloudName":"...","apiKey":"...","apiSecret":"...","folder":"trustvault-private"}`
   - `MAX_FILE_SIZE=4194304` (recommended on Vercel Hobby/Pro due to Vercel's 4.5 MB serverless function payload limit)
   - `ADMIN_EMAIL=<your admin email>`
3. Do **not** set `VITE_API_URL` when frontend and backend share the same Vercel domain (requests default to same-origin `/api`).
4. Run `npm run seed:admin` once locally against your production `MONGODB_URI` to create the initial administrator.

### Option B: Separated Backend (Render) + Frontend (Vercel)

#### Backend on Render
1. Connect this repository to Render using the root `render.yaml` Blueprint (or create a Web Service with Root Directory `backend`, Build Command `npm install`, Start Command `npm start`).
2. Configure environment variables:
   - `NODE_ENV=production`
   - `MONGODB_URI=<your Atlas SRV URI>`
   - `JWT_SECRET` & `COOKIE_SECRET` (64-byte hex strings)
   - `FRONTEND_URL=https://your-app.vercel.app`
   - `PRIVATE_STORAGE_PROVIDER=cloudinary`
   - `PRIVATE_STORAGE_CREDENTIALS={"cloudName":"...","apiKey":"...","apiSecret":"...","folder":"trustvault-private"}`
3. Run `npm run seed:admin` once against your production `MONGODB_URI` to create the initial administrator.

#### Frontend on Vercel
1. Import the repository in Vercel with **Root Directory** set to `frontend` and Framework Preset **Vite**.
2. `frontend/vercel.json` handles SPA client-side routing rewrites.
3. Set Environment Variable `VITE_API_URL=https://your-render-backend.onrender.com`.
4. Ensure `FRONTEND_URL` on Render exactly matches your Vercel production URL so CORS and `SameSite=None; Secure` cookies work seamlessly.

---

## API Documentation

All state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) when authenticated via cookie require the `X-CSRF-Token` header obtained from `/api/auth/csrf-token`, `/api/auth/login`, `/api/auth/register`, or `/api/auth/me`.

### Authentication & Users
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/csrf-token` | Public | Issues HttpOnly CSRF nonce cookie & returns signed `csrfToken` |
| `POST` | `/api/auth/register` | Public | Registers a standard `user` (rejects elevated `role` with `403`) |
| `POST` | `/api/auth/login` | Public | Verifies bcrypt hash, sets HttpOnly JWT cookie, logs `LOGIN` / `LOGIN_DENIED` |
| `POST` | `/api/auth/logout` | Cookie | Clears auth & CSRF cookies, logs `LOGOUT` |
| `GET` | `/api/auth/me` | User | Returns authenticated user profile & fresh `csrfToken` |
| `GET` | `/api/users/search?email=` | User | Searches registered users by email (`_id`, `name`, `email` only) |

### Documents & Sharing
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/documents/upload` | User | Validates filename, MIME, magic bytes, size; stores privately; logs `UPLOAD` |
| `GET` | `/api/documents/owned` | User | Lists owned documents with search, MIME filter, sort, and active share count |
| `GET` | `/api/documents/shared` | User | Lists documents actively shared with the user |
| `GET` | `/api/documents/:id` | Owner / Shared | Returns metadata only if authorized; denies others (`403`/`404`) |
| `GET` | `/api/documents/:id/view` | Owner / VIEW / DOWNLOAD | Streams document inline with `no-store`; logs `VIEW` |
| `GET` | `/api/documents/:id/download` | Owner / DOWNLOAD | Streams document as attachment; rejects `VIEW`-only users (`403`); logs `DOWNLOAD` |
| `DELETE` | `/api/documents/:id` | Owner Only | Deletes private file, shares, and document metadata; logs `DELETE` |
| `POST` | `/api/documents/:id/share` | Owner Only | Grants `VIEW` or `DOWNLOAD` to registered user; blocks duplicates (`409`); logs `SHARE` |
| `GET` | `/api/documents/:id/shares` | Owner Only | Lists active and revoked shares for the document |
| `DELETE` | `/api/documents/:id/shares/:shareId` | Owner Only | Atomically sets share status to `REVOKED`; logs `REVOKE` |

### Dashboard, Audit & Admin
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/dashboard/stats` | User | Returns owned/shared counts, storage usage, and recent activity |
| `GET` | `/api/audit/my-documents` | User | Returns audit logs for user's own documents and sessions |
| `GET` | `/api/admin/audit` | Admin Only | Returns platform-wide audit logs with pagination and filters |
| `POST` | `/api/admin/audit/verify` | Admin Only | Verifies full SHA-256 hash chain integrity and sequence continuity |
| `GET` | `/api/admin/users` | Admin Only | Lists registered users and platform-wide storage/share statistics |
