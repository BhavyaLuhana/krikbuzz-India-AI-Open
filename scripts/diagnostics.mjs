import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';

// Use one clock for both calibration and receipt. An OS clock adjustment
// during a run must not look like a sudden network delay.
export const epoch = () => performance.timeOrigin + performance.now();
const round = n => Math.round(n*10)/10;
const max = values => values.length ? round(Math.max(...values)) : null;

export function observe(live) {
  const pauses = [], probes = [], timers = [], listeners = [];
  let previous = epoch();
  timers.push(setInterval(() => {
    const now = epoch();
    const lag = now-previous-50;
    if (lag >= 25) pauses.push({from:previous+50,to:now,lag});
    previous = now;
  },50));
  // Sample three existing connections, spaced across the test population.
  for (const index of new Set([0,Math.floor(live.length/2),live.length-1])) {
    const ws = live[index].ws;
    let pending;
    const pong = payload => {
      if (!pending || payload.toString() !== pending.tag) return;
      pending.to = epoch();
      pending = undefined;
    };
    ws.on('pong',pong);
    listeners.push(()=>ws.off('pong',pong));
    const ping = () => {
      const now = epoch();
      if (ws.readyState !== WebSocket.OPEN || (pending && now-pending.from < 10000)) return;
      pending = {from:now,tag:String(now),client:index+1};
      probes.push(pending);
      ws.ping(pending.tag);
    };
    ping();
    timers.push(setInterval(ping,2000));
  }
  return () => {
    timers.forEach(clearInterval);
    listeners.forEach(remove=>remove());
    return {pauses,probes};
  };
}

export function report(live, end, offset, uncertainty, broadcasts, observations) {
  const {pauses, probes} = observations;
  const timings = new Map(broadcasts.map(b=>[b.seq,b]));
  const rows = new Map();
  live.forEach((state,index) => {
    for (const {ball,received} of state.balls) {
      if (ball.seq>end) continue;
      const row = rows.get(ball.seq) ?? {ball,arrivals:[]};
      row.arrivals.push({client:index+1,ms:received+offset-ball.recordedAt});
      rows.set(ball.seq,row);
    }
  });
  const sequences = [];
  for (const {ball,arrivals} of rows.values()) {
    const sorted = arrivals.sort((a,b)=>a.ms-b.ms);
    const slow = sorted.at(-1);
    const timing = timings.get(ball.seq);
    const matched = timing?.recordedAt === ball.recordedAt && Number.isFinite(timing.enqueuedAt);
    const start = ball.recordedAt-offset;
    const overlap = x => x.from<=start+slow.ms+uncertainty && x.to>=start-uncertainty;
    const late = sorted.filter(a=>a.ms+uncertainty>=1000);
    sequences.push({
      seq:ball.seq,late:late.length,slowestClient:slow.client,
      minMs:round(sorted[0].ms),medianMs:round(sorted[Math.floor((sorted.length-1)/2)].ms),
      maxMs:round(slow.ms),spreadMs:round(slow.ms-sorted[0].ms),
      recordedToEnqueueMs:matched?timing.enqueuedAt-ball.recordedAt:null,
      commitToEnqueueMs:matched?timing.commitToEnqueueMs:null,
      estimatedAfterEnqueueMs:matched?round(slow.ms-(timing.enqueuedAt-ball.recordedAt)):null,
      localPauseMs:max(pauses.filter(overlap).map(x=>x.lag)),
      overlappingPingMs:max(probes.filter(overlap).map(x=>x.to-x.from))
    });
  }
  const complete = probes.filter(p=>p.to!==undefined);
  return {
    matchedBroadcasts:sequences.filter(s=>s.recordedToEnqueueMs!==null).length,
    sampledPongs:complete.length,unansweredAtStop:probes.length-complete.length,
    maxPingMs:max(complete.map(p=>p.to-p.from)),maxLocalPauseMs:max(pauses.map(x=>x.lag)),
    // Always show the worst delivery, plus every late one even on failed runs.
    deliveries:sequences.sort((a,b)=>b.maxMs-a.maxMs).filter((s,i)=>i===0 || s.late>0)
  };
}
