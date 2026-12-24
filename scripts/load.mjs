import { epoch, observe, report } from './diagnostics.mjs';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import WebSocket from 'ws';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:3000');
const count = Number(process.argv[3] ?? 100);
assert(Number.isSafeInteger(count) && count > 0, 'count must be a positive integer');
const sockets = new Set();
const timeout = Math.max(60000, count * 15000);
const deadline = performance.now() + timeout;
let offset = 0;
let stopObserving;
async function calibrate(samples) {
  let best = {offset:0, uncertainty:Infinity};
  for (let i=0;i<samples;i++) {
    const before = epoch();
    const clock = await get('/api/time');
    const after = epoch();
    assert(Number.isFinite(clock.now), 'invalid server clock');
    const uncertainty = (after-before)/2+1; // millisecond server timestamp resolution
    if (uncertainty < best.uncertainty) best = {offset:clock.now-(before+after)/2,uncertainty};
  }
  return best;
}
async function get(path) {
  const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Error(path + ': HTTP ' + response.status);
  return response.json();
}
async function snapshot() {
  const matches = await get('/api/matches');
  const match = matches.find(m => m.id === 'demo');
  assert(match && Number.isSafeInteger(match.seq), 'missing demo snapshot');
  return match.seq;
}
async function until(predicate, label) {
  while (!predicate()) {
    if (performance.now() >= deadline) throw Error('deadline: ' + label);
    await sleep(25);
  }
}
function connect(since) {
  const url = new URL('/ws', base);
  url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('matchId', 'demo');
  url.searchParams.set('since', String(since));
  const ws = new WebSocket(url);
  sockets.add(ws);
  const state = { ws, balls: [], error: null, closing: false };
  ws.on('message', raw => {
    try {
      const received = epoch();
      const ball = JSON.parse(raw.toString());
      if (ball.type !== 'ball') return;
      assert.equal(ball.matchId, 'demo');
      assert(Number.isSafeInteger(ball.seq), 'invalid sequence');
      state.balls.push({ ball, received });
    } catch (error) { state.error = error; }
  });
  ws.on('error', error => { state.error = error; });
  ws.on('close', () => {
    sockets.delete(ws);
    if (!state.closing) state.error ??= Error('unexpected socket close');
  });
  return state;
}
function close(state) {
  state.closing = true;
  if (state.ws.readyState === WebSocket.OPEN) state.ws.close();
  else if (state.ws.readyState !== WebSocket.CLOSED) state.ws.terminate();
}
function check(states) {
  for (const state of states) if (state.error) throw state.error;
}
async function ready(states) {
  await until(() => {
    check(states);
    return states.every(s => s.ws.readyState === WebSocket.OPEN);
  }, 'socket readiness');
}
async function waitThrough(states, seq) {
  await until(() => {
    check(states);
    return states.every(s => s.balls.some(b => b.ball.seq >= seq));
  }, 'sequence ' + seq);
}
async function verify(states, first, last) {
  const rest = await get('/api/matches/demo/balls?since=' + (first - 1));
  const map = new Map(rest.balls.map(b => [b.seq, b]));
  let gaps = 0, duplicates = 0;
  const latency = [];
  for (const state of states) {
    check([state]);
    const seen = new Set();
    let previous = first - 1;
    for (const entry of state.balls) {
      const { ball, received } = entry;
      if (ball.seq > last) continue;
      if (seen.has(ball.seq)) duplicates++;
      else if (ball.seq !== previous + 1) gaps++;
      seen.add(ball.seq);
      previous = ball.seq;
      assert(map.has(ball.seq), 'REST missing ' + ball.seq);
      // Commentary can finish between live delivery and the REST comparison.
      const core = ({ commentary, commentarySource, ...delivery }) => delivery;
      assert(isDeepStrictEqual(core(ball), core(map.get(ball.seq))), 'REST mismatch at ' + ball.seq);
      assert(Number.isFinite(ball.recordedAt), 'invalid recordedAt');
      latency.push(received + offset - ball.recordedAt);
    }
    if (previous !== last) gaps++;
  }
  console.log({ first, last, gaps, duplicates });
  assert.equal(gaps, 0, 'sequence gaps');
  assert.equal(duplicates, 0, 'duplicate sequences');
  return latency;
}
try {
  const startClock = await calibrate(7);
  offset = startClock.offset;
  const uncertainty = startClock.uncertainty;
  console.log({clockOffsetMs:offset,clockUncertaintyMs:uncertainty});
  const initial = await snapshot();
  const live = Array.from({ length: 50 }, () => connect(initial));
  await ready(live);
  // Establish a shared interval after all sockets are open. Earlier replay is excluded.
  stopObserving = observe(live);
  const boundary = await snapshot();
  const end = boundary + count;
  await waitThrough(live, end);
  const observations = stopObserving();
  stopObserving = undefined;
  for (const state of live) state.balls = state.balls.filter(x => x.ball.seq > boundary);
  const latencies = await verify(live, boundary + 1, end);
  latencies.sort((a, b) => a - b);
  const percentile = p => latencies[Math.max(0, Math.ceil(p * latencies.length) - 1)];
  console.log({ sockets: 50, samples: latencies.length, p50Ms: percentile(.5),
    p95Ms: percentile(.95), p99Ms: percentile(.99), maxMs: latencies.at(-1) });
  // Complete the independent replay check even when live latency fails.
  const late = live.flatMap(state => state.balls.filter(({ball, received}) =>
    ball.seq <= end && received + offset - ball.recordedAt + uncertainty >= 1000));
  const times = live[0].balls.filter(({ball}) => ball.seq <= end).map(({ball}) => ball.recordedAt);
  console.log({ lateSamples: late.length, affectedClients: live.filter(state =>
    state.balls.some(entry => late.includes(entry))).length,
    affectedSequences: [...new Set(late.map(entry => entry.ball.seq))],
    longestRecordedIntervalMs: times.length < 2 ? null : Math.max(...times.slice(1).map((t,i) => t-times[i])) });
  for (const state of live) close(state);
  let broadcasts = [];
  let clockStable = true;
  try {
    const data = await get('/api/time?diagnostics=1');
    if (Array.isArray(data.broadcasts)) broadcasts = data.broadcasts;
    const endClock = await calibrate(3);
    const shift = endClock.offset-offset;
    clockStable = Math.abs(shift) <= uncertainty+endClock.uncertainty;
    console.log({clockShiftMs:shift,endUncertaintyMs:endClock.uncertainty,clockStable});
  } catch (error) {
    console.warn('Diagnostic sample unavailable:', error.message);
  }
  console.log('Delivery diagnostics',JSON.stringify(report(live,end,offset,uncertainty,broadcasts,observations),null,2));

  const cursor = await snapshot();
  const warm = Array.from({ length: 10 }, () => connect(cursor));
  await ready(warm);
  await waitThrough(warm, cursor + 1);
  for (const state of warm) close(state);
  const resume = cursor + 1;
  // Keep the saved cursor fixed while at least three deliveries pass offline.
  let offlineHead = await snapshot();
  while (offlineHead < resume + 3) {
    if (performance.now() >= deadline) throw Error('deadline: offline deliveries');
    await sleep(100);
    offlineHead = await snapshot();
  }
  const replay = Array.from({ length: 10 }, () => connect(resume));
  await ready(replay);
  const liveHead = await snapshot();
  const replayEnd = liveHead + 1;
  await waitThrough(replay, replayEnd);
  await verify(replay, resume + 1, replayEnd);
  console.log({ reconnectSockets: 10, skippedAtLeast: 3, replayEnd });
  for (const state of replay) close(state);
  assert.equal(latencies.length,50*count,'missing live samples');
  assert(clockStable,'clock calibration changed during run, repeat measurement');
  assert(latencies.every(n=>n+uncertainty>=0),'clock calibration inconsistent');
  assert(latencies.every(n => n + uncertainty < 1000), 'latency reached 1 second');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  stopObserving?.();
  for (const ws of sockets) ws.terminate();
}
