import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { getJson, waitForReady } from '../scripts/load-http.mjs';

async function withServer(t, handler) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('getJson returns parsed JSON from the requested path', async t => {
  const base = await withServer(t, (request, response) => {
    assert.equal(request.url, '/payload');
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ready: true }));
  });

  assert.deepEqual(await getJson(base, '/payload', 500), { ready: true });
});

test('getJson timeout reports path, elapsed time, and configured budget', async t => {
  const base = await withServer(t, () => {});
  const budgetMs = 40;
  const started = performance.now();

  await assert.rejects(getJson(base, '/slow', budgetMs), error => {
    const elapsedMs = performance.now() - started;
    assert.match(error.message, /\/slow/);
    assert.match(error.message, /timed out/i);
    assert.match(error.message, new RegExp(`elapsed\\s+\\d+\\s*ms, budget\\s+${budgetMs}\\s*ms`, 'i'));
    assert.ok(elapsedMs < 500, `timeout took ${elapsedMs}ms`);
    return true;
  });
});

test('waitForReady retries 503 responses until health is ok', async t => {
  let attempts = 0;
  const base = await withServer(t, (_request, response) => {
    attempts += 1;
    if (attempts < 3) {
      response.writeHead(503, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ status: 'starting' }));
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok' }));
  });

  await waitForReady(base, 300, 5);
  assert.equal(attempts, 3);
});

test('waitForReady fails immediately on 404', async t => {
  let attempts = 0;
  const base = await withServer(t, (_request, response) => {
    attempts += 1;
    response.writeHead(404);
    response.end();
  });

  await assert.rejects(waitForReady(base, 500, 5), /404/);
  assert.equal(attempts, 1);
});

test('waitForReady stops retrying when its budget expires', async t => {
  let attempts = 0;
  const base = await withServer(t, (_request, response) => {
    attempts += 1;
    response.writeHead(503, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ status: 'starting' }));
  });

  const started = performance.now();
  await assert.rejects(waitForReady(base, 40, 5), error => {
    const elapsedMs = performance.now() - started;
    assert.match(error.message, /timed out/i);
    assert.ok(elapsedMs < 500, `readiness wait took ${elapsedMs}ms`);
    return true;
  });
  assert.ok(attempts >= 1);
});

test('getJson includes body reads in the request timeout', async t => {
  const base = await withServer(t, (_, response) => {
    response.writeHead(200, {'content-type':'application/json'});
    response.write('{"status":');
  });
  await assert.rejects(getJson(base, '/partial', 100), /GET \/partial .*timed out/);
});
