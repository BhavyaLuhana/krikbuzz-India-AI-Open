import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retryDelay } from '../web/src/retry.mjs';

test('retryDelay returns equal jitter within half to full exponential cap', () => {
  for (const attempt of [0, 1, 2, 5]) {
    const ceiling = Math.min(30_000, 750 * 2 ** attempt);
    assert.equal(retryDelay(attempt, () => 0), ceiling / 2);
    assert.equal(retryDelay(attempt, () => 1), ceiling);
    assert.equal(retryDelay(attempt, () => 0.25), ceiling * 0.625);
  }
});

test('retryDelay caps the exponential ceiling at 30 seconds', () => {
  assert.equal(retryDelay(10, () => 0), 15_000);
  assert.equal(retryDelay(10, () => 1), 30_000);
});