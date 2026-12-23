import express, { type ErrorRequestHandler } from 'express';
import type { Pool } from 'pg';
import { authRouter, requireAuth, requireAdmin } from './auth.js';

const handleError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const status =
    typeof error === 'object' && error !== null && 'status' in error &&
    typeof error.status === 'number' && Number.isInteger(error.status) &&
    error.status >= 400 && error.status < 500
      ? error.status
      : 500;

  if (status === 500) {
    console.error('Unhandled request error:', error);
  }

  const message =
    status === 400 ? 'Bad request' :
    status === 413 ? 'Request body too large' :
    status === 415 ? 'Unsupported media type' :
    status === 500 ? 'Internal server error' : 'Request failed';

  res.status(status).json({ error: message });
};

export function createApp(pool: Pool, jwtSecret: string): express.Express {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use(express.json({ limit: '100kb' }));
  app.use('/api/auth', authRouter(pool, jwtSecret));

  app.post(
    '/api/matches/:id/simulate',
    requireAuth(pool, jwtSecret),
    requireAdmin,
    (_req, res) => {
      res.status(501).json({ error: 'Simulator not implemented' });
    },
  );

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  app.use(handleError);

  return app;
}
