import { createApp } from './app.js';
import { connectDatabase, syncAllIndexes } from './config/db.js';
import { config } from './config/env.js';

/**
 * Sends a JSON response using raw Node http.ServerResponse primitives because
 * Vercel invokes this handler before Express attaches res.status() / res.json().
 */
function sendJson(res, statusCode, payload) {
  if (res.headersSent) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function getAppInstance() {
  if (!globalThis.__trustvaultServerlessApp) {
    globalThis.__trustvaultServerlessApp = createApp();
  }
  return globalThis.__trustvaultServerlessApp;
}

/**
 * Serverless Express request handler for Vercel Functions.
 * - Never calls app.listen().
 * - Validates required production env vars cleanly per invocation without throwing at module import time.
 * - Reuses cached MongoDB connection and Express app instance across warm invocations.
 * - Awaits response 'finish'/'close' before resolving so Vercel does not terminate async routes early.
 */
export default async function handler(req, res) {
  try {
    if (config.configErrors.length > 0) {
      const missingOrInvalidEnv = config.configErrors.map((e) => e.key);
      console.error('[TRUSTVAULT SERVERLESS CONFIG ERROR]', missingOrInvalidEnv.join(', '));
      return sendJson(res, 503, {
        error: 'Server configuration is incomplete. Check environment variables in Vercel Project Settings.',
        missingOrInvalidEnv,
        details: config.configErrors.map((e) => e.message)
      });
    }

    try {
      await connectDatabase();
      await syncAllIndexes();
    } catch (err) {
      console.error('[TRUSTVAULT SERVERLESS DB ERROR]', err?.message || err);
      return sendJson(res, 503, {
        error: 'Database connection unavailable. Verify MONGODB_URI and MongoDB Atlas Network Access.'
      });
    }

    const app = getAppInstance();
    return await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      res.once('finish', done);
      res.once('close', done);
      app(req, res);
    });
  } catch (err) {
    console.error('[TRUSTVAULT SERVERLESS UNEXPECTED ERROR]', err);
    return sendJson(res, 500, {
      error: 'Internal serverless execution error.',
      message: err?.message || 'Unexpected error'
    });
  }
}
