import { clusterConfig, connectRelay } from './relay.js';
import type { Ball } from './engine.js';
import { startSummaries } from './summaryWorker.js';
import { pushConfig, wicketSender } from './push.js';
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

// Retain the previous ten-connection ceiling while reserving two slots
// for the match writer and ordered publisher, and one for commentary.
function makePool(name:string, max:number) {
  const db = new pg.Pool({connectionString:databaseUrl, max, application_name:'krikbuzz-'+name,
    connectionTimeoutMillis:5000});
  db.on('error', error => console.error('Database pool error', name, error.name));
  return db;
}
const pool = makePool('api',7);
const realtime = makePool('live',2);
const background = makePool('commentary',1);
const initialHead = await head(realtime);
const reads = new MatchReads(pool);
const cluster = clusterConfig(process.env);
const primary = cluster?.role !== 'replica';
let relay: ReturnType<typeof connectRelay> | undefined;

function committed(ball:Ball) {
  hub.committed(ball);
  relay?.send({type:'commit',seq:ball.seq});
}
function publish(frame:object) {
  hub.emit(frame);
  relay?.send(frame);
}
function audience():boolean { return hub.hasAudience() || !!relay?.hasAudience(); }

const server = createServer(createApp(pool, jwtSecret, committed, publish, reads, realtime, !!cluster));
const worker = primary ? startCommentary(background, frame => {
  reads.invalidateCommentary();
  publish(frame);
}, audience) : null;
const summaries = primary ? startSummaries(background, publish, audience) : null;
const vapid = pushConfig();
if (!vapid) console.warn('Wicket alerts disabled. Check VAPID settings.');
const alerts = primary ? wicketSender(pool, vapid) : null;
const hub = attachHub(server, pool, initialHead, ball => {
  summaries?.onBall(ball);
  alerts?.enqueue(ball);
  worker?.wake();
}, reads, realtime, cluster ? () => relay?.presence() : undefined);
if (cluster) relay = connectRelay(cluster,hub,()=>reads.invalidateCommentary());
worker?.wake();
summaries?.wake();
let timer: NodeJS.Timeout;
let shuttingDown = false;

async function tick() {
  let wait = 150;
  try {
    const ball = await advance(realtime);
    if (ball) {
      committed(ball);
      wait = 2490;
    }
  } catch (error) {
    console.error('Simulator tick failed', error);
    wait = 1000;
  }
  if (!shuttingDown) timer = setTimeout(tick, wait);
}

server.listen(port, '0.0.0.0', () => {
  if (primary) void tick();
  console.log(`Krikbuzz listening on port ${port}`);
});

async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  clearTimeout(timer);
  relay?.stop();
  alerts?.stop();
  worker?.stop();
  summaries?.stop();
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
      await Promise.all([pool.end(), realtime.end(), background.end()]);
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
