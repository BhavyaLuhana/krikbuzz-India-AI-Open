import type { Server } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket, WebSocketServer } from 'ws';
import type { Pool } from 'pg';
import { head, parseSince, readPage } from './history.js';
import type { Ball } from './engine.js';

type Frame = { seq: number, data: string };
const encode = (ball: Ball): Frame => ({seq: ball.seq, data: JSON.stringify(ball)});
const maxBytes = 512 * 1024;

class Fan {
  pending: Frame[] | null = [];
  alive = true;
  constructor(readonly socket: WebSocket, private cursor: number) {}

  send(frame: Frame) {
    if (frame.seq <= this.cursor) return;
    if (frame.seq !== this.cursor + 1 || this.socket.bufferedAmount > maxBytes) {
      // A new connection can replay from the client's last applied sequence.
      this.socket.terminate();
      return;
    }
    this.socket.send(frame.data);
    this.cursor = frame.seq;
  }

  publish(frame: Frame) {
    if (this.socket.readyState !== WebSocket.OPEN) return;
    if (!this.pending) return this.send(frame);
    if (this.pending.length >= 512) return this.socket.terminate();
    this.pending.push(frame);
  }

  async replay(pool: Pool) {
    const through = await head(pool);
    if (this.cursor > through) return this.socket.close(1008, 'Invalid cursor');
    while (this.cursor < through && this.socket.readyState === WebSocket.OPEN) {
      const batch = await readPage(pool, this.cursor, through);
      if (!batch.length) throw new Error('Missing delivery in replay');
      for (const ball of batch) {
        const deadline = Date.now() + 10000;
        while (this.socket.bufferedAmount > maxBytes / 2) {
          if (this.socket.readyState !== WebSocket.OPEN) return;
          if (Date.now() > deadline) return this.socket.terminate();
          await delay(20);
        }
        if (this.socket.readyState !== WebSocket.OPEN) return;
        this.send(encode(ball));
      }
    }
    // One ordered publisher. No await between draining and going live.
    for (const frame of this.pending ?? []) {
      if (this.socket.readyState !== WebSocket.OPEN) return;
      this.send(frame);
    }
    this.pending = null;
  }
}

export function attachHub(server: Server, pool: Pool, initialHead: number) {
  const wss = new WebSocketServer({server, path: '/ws', maxPayload: 4096, perMessageDeflate: false});
  const fans = new Set<Fan>();
  wss.on('connection', (socket, req) => {
    socket.on('error', () => socket.terminate());
    const query = new URL(req.url!, 'http://localhost').searchParams;
    const since = parseSince(query.get('since') ?? undefined);
    if (query.get('matchId') !== 'demo' || since === null || query.getAll('since').length > 1)
      return socket.close(1008, 'Invalid match or cursor');
    const fan = new Fan(socket, since);
    fans.add(fan);
    socket.on('close', () => fans.delete(fan));
    socket.on('pong', () => { fan.alive = true; });
    void fan.replay(pool).catch(error => {
      console.error('Replay failed', error.message);
      socket.terminate();
    });
  });

  let published = initialHead;
  let active = false;
  let requested = false;
  let stopped = false;
  async function drain() {
    requested = true;
    if (active || stopped) return;
    active = true;
    try {
      while (requested && !stopped) {
        requested = false;
        const batch = await readPage(pool, published, 2147483647);
        for (const ball of batch) {
          if (ball.seq !== published + 1) throw new Error('Missing committed delivery');
          const frame = encode(ball);
          for (const fan of fans) fan.publish(frame);
          published = ball.seq;
        }
        if (batch.length === 256) requested = true;
      }
    } catch (error) {
      console.error('Delivery broadcast failed, retrying', error);
    } finally {
      active = false;
    }
  }
  const wake = () => { void drain(); };
  const poll = setInterval(() => { if (fans.size) wake(); }, 250);
  const heartbeat = setInterval(() => {
    for (const fan of fans) {
      if (!fan.alive) fan.socket.terminate();
      else if (fan.socket.readyState === WebSocket.OPEN) {
        fan.alive = false;
        fan.socket.ping();
      }
    }
  }, 20000);
  return {wake, stop() {
    stopped = true;
    clearInterval(poll);
    clearInterval(heartbeat);
    for (const socket of wss.clients) socket.terminate();
    wss.close();
  }};
}
