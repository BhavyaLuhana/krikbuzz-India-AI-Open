import { pushRouter, pushConfig } from './push.js';
import { ask } from './ask.js';
import { predictions } from './predictions.js';
import { chat } from './chat.js';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { relative, sep } from 'node:path';
import compression from 'compression';
import express, { type ErrorRequestHandler } from 'express';
import type { Pool } from 'pg';
import { authRouter, requireAuth, requireAdmin } from './auth.js';
import type { MatchReads } from './reads.js';
import { snapshot, advance, type Ball } from './engine.js';
import { readPage, head, parseSince } from './history.js';
import { recentBroadcasts } from './timing.js';
import { latestSummaries } from './summaryStore.js';

const staticRoot = fileURLToPath(new URL('../web/dist/', import.meta.url));
const compressPublic = compression({
  threshold: 1024,
  filter: (req, res) => res.statusCode === 200 &&
    !res.hasHeader('Set-Cookie') && compression.filter(req, res),
});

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

export function createApp(pool: Pool, jwtSecret: string, wake: (ball: Ball) => void = () => {}, publish: (frame:object)=>void = () => {}, reads?: MatchReads, writer: Pool = pool, shared = false): express.Express {
  const app = express();
  app.disable('x-powered-by');

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/time', (req, res) => {
    const now = Date.now();
    res.json(req.query.diagnostics === '1' ? { now, broadcasts: recentBroadcasts() } : { now });
  });

  app.use(express.json({ limit: '100kb' }));
  app.use('/api/push', pushRouter(pool, jwtSecret, pushConfig()));
  app.use('/api/auth', authRouter(pool, jwtSecret));

  app.use('/api/matches/demo', predictions(pool, jwtSecret, reads), chat(pool, jwtSecret, publish, shared), ask(pool));

  app.get('/api/matches/demo/summaries', compressPublic, async (_req, res) => {
    res.json({ summaries: await latestSummaries(pool) });
  });

  app.get('/api/matches', compressPublic, async (_req, res) => {
    res.json(await (reads ? reads.snapshot() : snapshot(pool)));
  });

  app.get('/api/matches/:id/balls', compressPublic, async (req, res) => {
    if (req.params.id !== 'demo') {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const since = parseSince(req.query.since);
    if (since === null) {
      res.status(400).json({ error: 'Invalid since' });
      return;
    }

    const through = await head(pool);
    const abort = new AbortController();
    const onClose = () => abort.abort();
    res.on('close', onClose);
    let cursor = since;
    let first = true;
    res.type('json');
    try {
      while (cursor < through && !res.destroyed) {
        const page = await readPage(pool, cursor, through);
        if (res.destroyed) return;
        if (page.length === 0) break;

        const prefix = first ? '{"balls":[' : ',';
        const chunk = prefix + page.map(ball => JSON.stringify(ball)).join(',');
        first = false;
        cursor = page[page.length - 1].seq;
        if (!res.write(chunk) && !res.destroyed) {
          await once(res, 'drain', { signal: abort.signal });
        }
      }
      if (!res.destroyed) res.end(first ? '{"balls":[]}' : ']}');
    } catch (error) {
      if (!abort.signal.aborted) throw error;
    } finally {
      res.off('close', onClose);
    }
  });

  app.post(
    '/api/matches/:id/simulate',
    requireAuth(pool, jwtSecret),
    requireAdmin,
    async (req, res) => {
      if (req.params.id !== 'demo') {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const ball = await advance(writer, true);
      if (!ball) throw new Error('Forced simulation returned no ball');
      wake(ball);
      res.status(200).json(ball);
    },
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  app.use(compressPublic, express.static(staticRoot, {
    setHeaders(res, filePath) {
      const assetPath = relative(staticRoot, filePath).split(sep).join('/');
      if (/^assets\/(?:[^/]+\/)*[^/]+-[A-Za-z0-9_-]{8}\.[^/]+$/.test(assetPath)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }));
  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  app.use(handleError);

  return app;
}
