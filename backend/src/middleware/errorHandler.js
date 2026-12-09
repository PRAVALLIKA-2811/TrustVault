import multer from 'multer';
import { config } from '../config/env.js';

export class AppError extends Error {
  constructor(statusCode, message, code = 'APP_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function notFoundHandler(_req, res) {
  res.status(404).json({ error: 'Endpoint not found.' });
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: `File exceeds maximum allowed size of ${Math.round(config.maxFileSize / (1024 * 1024))} MB.`
      });
    }
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Malformed JSON request body.' });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ error: err.message, code: err.code });
  }

  if (err?.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid identifier format.' });
  }

  if (err?.code === 11000) {
    return res.status(409).json({ error: 'Resource conflict: duplicate record.' });
  }

  if (!config.isTest) {
    console.error('[TRUSTVAULT ERROR]', err);
  }

  return res.status(500).json({
    error: 'An unexpected internal error occurred.'
  });
}
