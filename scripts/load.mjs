import { epoch, observe, report } from './diagnostics.mjs';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import WebSocket from 'ws';
import { getJson, waitForReady } from './load-http.mjs';
import { retryDelay } from '../web/src/retry.mjs';

const args = process.argv.slice(2);
const resilience = args[0] === '--resilience';
if (resilience) args.shift();
const run = Date.now().toString(36);
let phase = 'live';
const base = new URL(args[0] ?? 'http://127.0.0.1:3000');
const count = Number(args[1] ?? (resilience ? 20 : 100));
assert(Number.isSafeInteger(count) && count > 0, 'count must be a positive integer');
const sockets = new Set();
const timeout = Math.max(60000, count * 15000);
let deadline;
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
const get = path => getJson(base, path);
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
function connect(since, client, balls = [], attempt = 0) {
  const probe = [run, phase, client, attempt].join('-');
  const started = performance.now();
  const url = new URL('/ws', base);
  url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('matchId', 'demo');
  url.searchParams.set('since', String(since));
  url.searchParams.set('probe', probe);
  const ws = new WebSocket(url);
  sockets.add(ws);
  const state = { ws, client, balls, attempt, error: null, closing: false };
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
  ws.on('error', error => {
    state.transportError = error.message;
    // ws emits close after error. Keep both the transport error and close metadata.
  });
  ws.on('close', (code, reason) => {
    sockets.delete(ws);
    if (state.closing || stopping) return;
    const details = { at: new Date().toISOString(), probe, client, code, reason: reason.toString(),
      since, lastSeq: balls.at(-1)?.ball.seq ?? since, durationMs: Math.round(performance.now()-started),
      injected: !!state.injected, error: state.transportError };
    if (resilience) {
      console.warn('Disconnected', JSON.stringify(details));
      state.retryAt = performance.now() + retryDelay(attempt);
    } else state.error ??= Error('unexpected socket close ' + JSON.stringify(details));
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
async function recover() {
  assert(count >= 6, 'resilience needs at least six deliveries');
  phase = 'recover';
  const initial = await snapshot();
  const clients = Array.from({length:50}, (_,i) => connect(initial, i+1));
  let retries = 0;
  const through = (seq, hold = false) => until(() => {
    check(clients);
    for (const [i, state] of clients.entries()) {
      if (hold && i < 10) continue;
      if (state.retryAt <= performance.now()) {
        assert(state.attempt < 5, 'retry limit for client ' + state.client);
        const since = state.balls.at(-1)?.ball.seq ?? initial;
        clients[i] = connect(since, state.client, state.balls, state.attempt+1);
        retries++;
      }
    }
    return clients.every((s,i) => (hold && i < 10) ||
      (s.ws.readyState === WebSocket.OPEN && s.balls.at(-1)?.ball.seq >= seq));
  }, 'recovery through ' + seq);
  await through(initial+1);
  const interrupted = clients.slice(0,10);
  const boundary = Math.max(...interrupted.map(s => s.balls.at(-1).ball.seq));
  for (const s of interrupted) {
    s.injected = true;
    s.ws.terminate();
  }
  await through(boundary+3, true);
  const resume = performance.now();
  // Stagger retries even when the forced outage lasted longer than the first delay.
  for (const s of interrupted) if (s.retryAt <= resume) s.retryAt = resume + retryDelay(s.attempt);
  const head = await snapshot();
  await through(head);
  const catchUpMs = Math.round(performance.now()-resume);
  const end = Math.max(initial+count, head+1);
  await through(end);
  await verify(clients, initial+1, end);
  check(clients);
  assert(interrupted.every((s,i) => clients[i] !== s), 'interruption was not recovered');
  assert(clients.every(s => s.ws.readyState === WebSocket.OPEN), 'disconnected during verification');
  for (const s of clients) close(s);
  console.log({clients:50, interrupted:10, recovered:10, retries, catchUpMs, end});
}

async function strict() {
  const startClock = await calibrate(7);
  offset = startClock.offset;
  const uncertainty = startClock.uncertainty;
  console.log({clockOffsetMs:offset,clockUncertaintyMs:uncertainty});
  const initial = await snapshot();
  const live = Array.from({ length: 50 }, (_, i) => connect(initial, i+1));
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
  check(live);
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
  phase = 'warm';
  const warm = Array.from({ length: 10 }, (_, i) => connect(cursor, i+1));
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
  phase = 'replay';
  const replay = Array.from({ length: 10 }, (_, i) => connect(resume, i+1));
  await ready(replay);
  const liveHead = await snapshot();
  const replayEnd = liveHead + 1;
  await waitThrough(replay, replayEnd);
  await verify(replay, resume + 1, replayEnd);
  console.log({ reconnectSockets: 10, skippedAtLeast: 3, replayEnd });
  check(replay);
  for (const state of replay) close(state);
  assert.equal(latencies.length,50*count,'missing live samples');
  assert(clockStable,'clock calibration changed during run, repeat measurement');
  assert(latencies.every(n=>n+uncertainty>=0),'clock calibration inconsistent');
  assert(latencies.every(n => n + uncertainty < 1000), 'latency reached 1 second');
}
let stopping = false;
try {
  console.log('Checking /api/health (up to 90 seconds)...');
  const startup = await waitForReady(base);
  console.log('Server ready', startup);
  deadline = performance.now() + timeout;
  await (resilience ? recover() : strict());
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  stopping = true;
  stopObserving?.();
  for (const ws of sockets) ws.terminate();
}
