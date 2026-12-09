import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config/env.js';
import { csrfProtection } from './middleware/csrf.js';
import { AppError, errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRateLimiters } from './middleware/rateLimiter.js';
import { createAdminRouter } from './routes/adminRoutes.js';
import { createAuditRouter } from './routes/auditRoutes.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createDashboardRouter } from './routes/dashboardRoutes.js';
import { createDocumentRouter } from './routes/documentRoutes.js';
import { createUserRouter } from './routes/userRoutes.js';

export function createApp(options = {}) {
  const app = express();

  if (config.isProd || config.isVercel) {
    app.set('trust proxy', 1);
  }

  const limiters = createRateLimiters(options.rateLimits);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' }
    })
  );

  const corsOptions = {
    origin(origin, callback) {
      // Allow requests without Origin (e.g., curl, healthchecks, Supertest)
      if (!origin) return callback(null, true);
      if (config.allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new AppError(403, 'CORS policy: origin not allowed.', 'CORS_FORBIDDEN'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    exposedHeaders: ['Content-Disposition', 'Content-Length', 'Content-Type']
  };

  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));

  app.use(cookieParser(config.cookieSecret));
  app.use(express.json({ limit: '100kb' }));

  app.get('/', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'trustvault-api' });
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'trustvault-api' });
  });

  app.use('/api', limiters.apiRateLimiter);
  app.use('/api', csrfProtection);

  app.use('/api/auth', createAuthRouter(limiters));
  app.use('/api/documents', createDocumentRouter(limiters));
  app.use('/api/audit', createAuditRouter());
  app.use('/api/admin', createAdminRouter());
  app.use('/api/dashboard', createDashboardRouter());
  app.use('/api/users', createUserRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
