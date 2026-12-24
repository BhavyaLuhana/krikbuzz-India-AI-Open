import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setImmediate as nextTurn } from 'node:timers/promises';
import WebSocket from 'ws';
import { attachHub } from '../dist/hub.js';

const ball = seq => ({
  type: 'ball', matchId: 'demo', seq, recordedAt: Date.now(),
  legal: true, score: {legalBalls: seq, wickets: 0, runs: 0, target: null}
});

async function fixture(t) {
  const rows = new Map();
  const queries = [];
  let intercept;
  let head = 0;
  const pool = {
    async query(sql, args) {
      queries.push({sql, args});
      if (!args) return {rows: [{seq: head}]};
      const [, cursor, through] = args;
      const result = {rows: [...rows.values()]
        .filter(b => b.seq > cursor && b.seq <= through)
        .sort((a, b) => a.seq - b.seq).slice(0, 256)
        .map(payload => ({payload}))};
      if (intercept) {
        const hook = intercept;
        intercept = undefined;
        await hook();
      }
      return result;
    }
  };
  const server = createServer();
  const hub = attachHub(server, pool, 0);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/ws?matchId=demo&since=0');
  const received = [];
  ws.on('message', raw => received.push(JSON.parse(raw)));
  t.after(() => { ws.terminate(); hub.stop(); server.close(); });
  await once(ws, 'open');
  await nextTurn();
  queries.length = 0;
  return {
    hub, queries, received, ws,
    store(b) { rows.set(b.seq, b); head = Math.max(head, b.seq); },
    interceptNext(hook) { intercept = hook; }
  };
}

function waitForCount(ws, received, count) {
  if (received.length >= count) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onMessage = () => {
      if (received.length >= count) { cleanup(); resolve(); }
    };
    const onClose = () => { cleanup(); reject(new Error('Socket closed early')); };
    const cleanup = () => { ws.off('message', onMessage); ws.off('close', onClose); };
    ws.on('message', onMessage);
    ws.on('close', onClose);
  });
}

test('committed publishes ordered balls without rereading and ignores a delayed poll', {timeout: 6000}, async t => {
  const f = await fixture(t);
  let started, release;
  const pollStarted = new Promise(resolve => { started = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  t.after(() => release());
  f.interceptNext(async () => { started(); await blocked; });
  const one = ball(1), two = ball(2);
  f.store(one);
  f.hub.wake();
  await pollStarted;
  f.hub.committed(one);
  f.store(two); f.hub.committed(two);
  await waitForCount(f.ws, f.received, 2);
  assert.deepEqual(f.received, [one, two]);
  assert.equal(f.queries.length, 1);
  release();
  await nextTurn();
  // A subsequent fallback read sees the already published rows only if its cursor is stale.
  f.hub.wake();
  await nextTurn();
  assert.equal(f.queries.at(-1).args[1], 2);
  assert.deepEqual(f.received, [one, two]);
});

test('out-of-order committed recovers missing balls through the database', {timeout: 6000}, async t => {
  const f = await fixture(t);
  const one = ball(1), two = ball(2);
  f.store(one); f.store(two);
  f.hub.committed(two);
  await waitForCount(f.ws, f.received, 2);
  assert.deepEqual(f.received, [one, two]);
  assert.ok(f.queries.some(q => q.args && q.args[1] === 0));
});
