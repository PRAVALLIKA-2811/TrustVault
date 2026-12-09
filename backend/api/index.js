let cachedHandler = null;

export default async function handler(req, res) {
  try {
    if (!cachedHandler) {
      const mod = await import('../src/serverless.js');
      cachedHandler = mod.default;
    }
    return await cachedHandler(req, res);
  } catch (err) {
    console.error('[TRUSTVAULT BACKEND VERCEL BOOTSTRAP ERROR]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'Serverless function failed during module initialization.',
          code: err?.code || 'BOOTSTRAP_ERROR',
          message: err?.message || 'Unknown bootstrap error'
        })
      );
    }
  }
}
