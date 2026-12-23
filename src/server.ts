import 'dotenv/config';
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

const app = createApp(pool, jwtSecret);
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`Krikbuzz listening on port ${port}`);
});

let shuttingDown = false;

async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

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
