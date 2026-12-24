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

test('one missed pong is tolerated, two close a silent peer with a correlated reason', {timeout: 5000}, async t => {
  const server = createServer();
  const pool = {query: async () => ({rows:[{seq:0}]})};
  const logged = new Promise(resolve => {
    t.mock.method(console, 'warn', (label, details) => {
      if (label !== 'WebSocket closed') return;
      const entry = JSON.parse(details);
      if (entry.probe === 'test-1') resolve(entry);
    });
  });
  const intervals = t.mock.method(globalThis, 'setInterval');
  const hub = attachHub(server, pool, 0);
  const tick = intervals.mock.calls.find(call => call.arguments[1] === 20000).arguments[0];
  intervals.mock.restore();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'ws://127.0.0.1:' + server.address().port + '/ws?matchId=demo&probe=test-1';
  const ws = new WebSocket(url, {autoPong:false});
  t.after(() => { ws.terminate(); hub.stop(); server.close(); });
  await once(ws, 'open');
  for (let i=0; i<2; i++) {
    const ping = once(ws, 'ping');
    tick();
    await ping;
    assert.equal(ws.readyState, WebSocket.OPEN);
  }
  const closed = once(ws, 'close');
  tick();
  assert.equal((await closed)[0], 1006);
  const log = await logged;
  assert.equal(log.cause, 'heartbeat-timeout');
  assert.equal(log.probe, 'test-1');
  assert.equal(log.missed, 2);
});
