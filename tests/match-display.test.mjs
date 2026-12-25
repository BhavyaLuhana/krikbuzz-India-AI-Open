import test from 'node:test';
import assert from 'node:assert/strict';
import { currentOver, motionFor } from '../web/src/match-display.mjs';

const ball = (innings, over, seq, overrides = {}) => ({
  innings, over, seq, batRuns: 0, wicket: false, legal: true, ...overrides
});

test('currentOver selects the highest over in the requested innings and keeps input order', () => {
  const balls = [
    ball(1, 2, 4, { batRuns: 1 }),
    ball(2, 5, 8, { batRuns: 4 }),
    ball(1, 3, 7, { batRuns: 6 }),
    ball(1, 3, 5, { batRuns: 2 }),
    ball(1, 1, 2, { batRuns: 1 })
  ];

  assert.deepEqual(currentOver(balls, 1), {
    balls: [balls[2], balls[3]],
    remaining: 4
  });
});

test('currentOver preserves wides and no-balls after five legal deliveries', () => {
  const balls = [
    ball(1, 4, 10),
    ball(1, 4, 11, { legal: false, extraType: 'wide' }),
    ball(1, 4, 12),
    ball(1, 4, 13, { legal: false, extraType: 'no-ball' }),
    ball(1, 4, 14),
    ball(1, 4, 15),
    ball(1, 4, 16)
  ];

  assert.deepEqual(currentOver(balls, 1), { balls, remaining: 1 });
});

test('currentOver reports zero remaining after the sixth legal ball until the next over', () => {
  const completed = Array.from({ length: 6 }, (_, index) => ball(1, 2, index + 1));
  assert.deepEqual(currentOver(completed, 1), { balls: completed, remaining: 0 });

  const nextOver = [...completed, ball(1, 3, 7)];
  assert.deepEqual(currentOver(nextOver, 1), { balls: [nextOver[6]], remaining: 5 });
});

test('currentOver returns an empty over when the innings has no deliveries', () => {
  assert.deepEqual(currentOver([], 1), { balls: [], remaining: 6 });
  assert.deepEqual(currentOver([ball(2, 0, 1)], 1), { balls: [], remaining: 6 });
});

test('motionFor prioritizes wickets and recognizes boundaries by bat runs', () => {
  assert.equal(motionFor(ball(1, 0, 1, { wicket: true, batRuns: 6 })), 'wicket');
  assert.equal(motionFor(ball(1, 0, 2, { batRuns: 6 })), 'six');
  assert.equal(motionFor(ball(1, 0, 3, { batRuns: 4 })), 'four');
  assert.equal(motionFor(ball(1, 0, 4, { batRuns: 3 })), 'delivery');
});

test('motionFor recognizes a four or six on a no-ball', () => {
  assert.equal(motionFor(ball(1, 0, 1, { batRuns: 6, legal: false, extraType: 'no-ball' })), 'six');
  assert.equal(motionFor(ball(1, 0, 2, { batRuns: 4, legal: false, extraType: 'no-ball' })), 'four');
});
