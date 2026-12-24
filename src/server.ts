import { MatchReads } from './reads.js';
import { startCommentary } from './commentary.js';
import 'dotenv/config';
import { createServer } from 'node:http';
import { attachHub } from './hub.js';
import { head } from './history.js';
import { advance } from './engine.js';
import pg from 'pg';
import { createApp } from './app.js';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.JWT_SECRET;
const port = Number(process.env.PORT ?? '3000');

if (!databaseUrl?.trim()) {
  throw new Error('DATABASE_URL is required');
}
if (!jwtSecret || jwtSecret.startsWith('replace_with_') || Buffer.byteLength(jwtSecret.trim(), 'utf8') < 32) {
  throw new Error('JWT_SECRET must be at least 32 bytes');
}
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

const pool = new pg.Pool({ connectionString: databaseUrl });
pool.on('error', (error) => {
  console.error('Unexpected database pool error:', error);
});

const initialHead = await head(pool);
const reads = new MatchReads(pool);
const server = createServer(createApp(pool, jwtSecret, ball => hub.committed(ball), frame => hub.emit(frame), reads));
const worker = startCommentary(pool, frame => { reads.invalidateCommentary(); hub.emit(frame); }, () => hub.hasAudience());
const hub = attachHub(server, pool, initialHead, () => worker.wake(), reads);
worker.wake();
let timer: NodeJS.Timeout;
let shuttingDown = false;

async function tick() {
  let wait = 150;
  try {
    const ball = await advance(pool);
    if (ball) {
      hub.committed(ball);
      wait = 2490;
    }
  } catch (error) {
    console.error('Simulator tick failed', error);
    wait = 1000;
  }
  if (!shuttingDown) timer = setTimeout(tick, wait);
}

server.listen(port, '0.0.0.0', () => {
  void tick();
  console.log(`Krikbuzz listening on port ${port}`);
});

async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  clearTimeout(timer);
  worker.stop();
  hub.stop();

  try {
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
        server.closeIdleConnections();
      });
    }
  } catch (error) {
    console.error('Failed to close HTTP server:', error);
    process.exitCode = 1;
  } finally {
    try {
      await pool.end();
    } catch (error) {
      console.error('Failed to close database pool:', error);
      process.exitCode = 1;
    }
  }
}

server.on('error', (error) => {
  console.error('HTTP server error:', error);
  process.exitCode = 1;
  void shutdown();
});

process.on('SIGINT', () => { void shutdown(); });
process.on('SIGTERM', () => { void shutdown(); });
