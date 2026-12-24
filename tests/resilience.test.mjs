import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request as httpRequest } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { CircuitBreaker } from '../dist/breaker.js';
import { createApp } from '../dist/app.js';

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

test('CircuitBreaker counts null and thrown failures, blocks calls, then allows recovery', async () => {
  const breaker = new CircuitBreaker(2, 20, 2);
  assert.equal(await breaker.run(async () => null), null);
  assert.equal(await breaker.run(async () => { throw new Error('offline'); }), null);
  assert.equal(await breaker.run(async () => 'blocked'), null);
  await delay(30);
  assert.equal(await breaker.run(async () => 'recovered'), 'recovered');
  assert.equal(await breaker.run(async () => 'available'), 'available');
});

test('CircuitBreaker permits only one recovery probe', async () => {
  const breaker = new CircuitBreaker(1, 15, 2);
  assert.equal(await breaker.run(async () => { throw new Error('offline'); }), null);
  await delay(25);
  const probe = deferred();
  const first = breaker.run(() => probe.promise);
  await Promise.resolve();
  assert.equal(await breaker.run(async () => 'extra probe'), null);
  probe.resolve('recovered');
  assert.equal(await first, 'recovered');
});

test('CircuitBreaker caps concurrent tasks', async () => {
  const breaker = new CircuitBreaker(2, 100, 2);
  const gates = [deferred(), deferred()];
  let active = 0;
  let peak = 0;
  const task = gate => breaker.run(async () => {
    peak = Math.max(peak, ++active);
    await gate.promise;
    active--;
    return 'ok';
  });
  const first = task(gates[0]);
  const second = task(gates[1]);
  await Promise.resolve();
  assert.equal(await breaker.run(async () => 'over capacity'), null);
  gates.forEach(gate => gate.resolve());
  assert.deepEqual(await Promise.all([first, second]), ['ok', 'ok']);
  assert.equal(peak, 2);
});

function get(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, headers }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('HTTP health is no-store and index revalidates', async t => {
  const app = createApp({ async query() { return { rows: [] }; } }, 'resilience-test-secret');
  const server = createServer(app).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;

  const health = await get(port, '/api/health');
  assert.equal(health.status, 200);
  assert.match(health.headers['cache-control'] ?? '', /no-store/);

  const index = await get(port, '/');
  assert.equal(index.status, 200);
  assert.match(index.headers['cache-control'] ?? '', /no-cache|max-age=0|must-revalidate/);
});

test('built assets are immutable and accept gzip', async t => {
  const app = createApp({ async query() { return { rows: [] }; } }, 'resilience-test-secret');
  const server = createServer(app).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;

  const index = await get(port, '/');
  assert.equal(index.status, 200);
  const assetPath = index.body.toString().match(/(?:src|href)="([^"]*\/assets\/[^"?#]+\.js)"/)?.[1];
  assert.ok(assetPath, 'index should reference a built JavaScript asset');
  const asset = await get(port, assetPath, { 'accept-encoding': 'gzip' });
  assert.equal(asset.status, 200);
  assert.match(asset.headers['cache-control'] ?? '', /immutable/);
  assert.equal(asset.headers['content-encoding'], 'gzip');
});
