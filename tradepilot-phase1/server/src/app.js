import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { env } from './config/env.js';
import { createAuthRouter } from './routes/auth.routes.js';
import usersRoutes from './routes/users.routes.js';
import portfoliosRoutes from './routes/portfolios.routes.js';
import watchlistsRoutes from './routes/watchlists.routes.js';
import marketDataRoutes from './routes/market-data.routes.js';
import { errorHandler, notFound } from './middleware/errors.js';
import {
  csrfOriginProtection,
  csrfTokenProtection
} from './middleware/csrf.js';
import csrfTokenRoutes from './routes/csrf-token.routes.js';

export function createApp({
  emailService,
  authRateLimit,
  authRateLimits = {
    register: 5,
    verifyEmail: 10,
    forgotPassword: 5,
    resetPassword: 5,
    login: 10,
    refresh: 30,
    logout: 30
  }
} = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());

  app.use(cors({
    origin: env.CLIENT_ORIGIN,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token']
  }));

  app.use(csrfOriginProtection);

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use(csrfTokenProtection);
  app.use('/api/v1/csrf-token', csrfTokenRoutes);

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'tradepilot-api' });
  });

  const effectiveLimits = authRateLimit === undefined
    ? authRateLimits
    : Object.fromEntries(
        Object.keys(authRateLimits).map((name) => [
          name,
          authRateLimit
        ])
      );

  const rateLimiters = Object.fromEntries(
    Object.entries(effectiveLimits).map(([name, limit]) => [
      name,
      rateLimit({
        windowMs: 15 * 60 * 1000,
        limit,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        handler: (_req, res) => {
          res.status(429).json({
            error: 'Too many requests. Please try again later.'
          });
        }
      })
    ])
  );

  app.use(
    '/api/v1/auth',
    createAuthRouter({ emailService, rateLimiters })
  );

  app.use('/api/v1/users', usersRoutes);
  app.use('/api/v1/portfolios', portfoliosRoutes);
  app.use('/api/v1/watchlists', watchlistsRoutes);
  app.use('/api/v1/market-data', marketDataRoutes);

  if (env.NODE_ENV === 'production') {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const clientDistPath = path.resolve(currentDir, '../../client/dist');

    app.use(express.static(clientDistPath));

    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/api/') ||
        req.method !== 'GET' ||
        path.extname(req.path) ||
        !req.accepts('html')
      ) {
        return next();
      }

      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
