import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import WebSocket from 'ws';
import { attachHub } from '../dist/hub.js';

test('commits overlap registration, replay and a missed wake-up', {timeout: 6000}, async t => {
  // Delay the first replay page until the publisher has buffered 82 and 83.
  let last = 82;
  let release, reading;
  const blocked = new Promise(resolve => { release = resolve; });
  const pageStarted = new Promise(resolve => { reading = resolve; });
  const pool = {
    async query(sql, args) {
      if (!args) return { rows: [{seq: last}] };
      const [, cursor, through] = args;
      if (through === 82) {
        reading();
        await blocked;
      }
      const rows = [];
      for (let seq = cursor + 1; seq <= Math.min(last, through); seq++) {
        rows.push({payload: {type:'ball', seq}});
      }
      if (through > 82 && last === 83) setImmediate(release);
      return {rows};
    }
  };
  const server = createServer();
  const hub = attachHub(server, pool, 81);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/ws?matchId=demo&since=80');
  t.after(() => { release(); ws.terminate(); hub.stop(); server.close(); });
  const received = [];
  const done = new Promise((resolve, reject) => {
    ws.on('error', reject);
    ws.on('message', raw => {
      const { seq } = JSON.parse(raw);
      received.push(seq);
      if (seq === 83) last = 84; // no wake(), fallback polling must deliver
      if (seq === 84) resolve();
    });
  });
  await pageStarted;
  last = 83;
  hub.wake();
  await done;
  assert.deepEqual(received, [81, 82, 83, 84]);
});
