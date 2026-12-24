import type { Ball } from './engine.js';

type Transaction = {waitMs:number; transactionMs:number; committedAt:number};
const timings = new WeakMap<Ball, Transaction>();
const samples: number[][] = [];
type Broadcast = Pick<Ball, 'seq' | 'recordedAt'> & {
  enqueuedAt:number;
  commitToEnqueueMs:number;
  fanoutMs:number;
  clients:number;
};
const broadcasts: Broadcast[] = [];
const broadcastLimit = 256;

export function recentBroadcasts(): readonly Broadcast[] {
  return broadcasts.slice();
}
const round = (n:number) => Math.round(n*100)/100;

export function markCommit(ball:Ball, started:number, acquired:number) {
  const committedAt = performance.now();
  timings.set(ball, {waitMs: acquired-started, transactionMs: committedAt-acquired, committedAt});
}

// Only an ordered, locally committed ball has transaction timings. Recovery
// reads and replay frames must never be mixed into live latency percentiles.
export function recordBroadcast(ball:Ball, start:number, clients:number) {
  const transaction = timings.get(ball);
  if (!transaction || clients === 0) return;
  const end = performance.now();
  const enqueuedAt = Date.now();
  const values = [transaction.waitMs,transaction.transactionMs,start-transaction.committedAt,
    end-start,end-transaction.committedAt];
  const names = ['poolWaitMs','transactionMs','commitToHubMs','fanoutMs','commitToEnqueueMs'];
  if (broadcasts.length === broadcastLimit) broadcasts.shift();
  broadcasts.push({seq:ball.seq, recordedAt:ball.recordedAt, enqueuedAt,
    commitToEnqueueMs:round(values[4]), fanoutMs:round(values[3]), clients});
  samples.push(values);
  if (values[0]+values[1]+values[4] >= 250 || process.env.LOG_BALL_TIMINGS === '1') {
    console.info('Ball timing', {seq:ball.seq, clients,
      ...Object.fromEntries(names.map((name,i)=>[name,round(values[i])]))});
  }
  if (samples.length === 20) {
    const summary = Object.fromEntries(names.map((name,i)=>{
      const sorted=samples.map(row=>row[i]).sort((a,b)=>a-b);
      const percentile=(p:number)=>round(sorted[Math.ceil(p*sorted.length)-1]);
      return [name,{p50:percentile(.5),p95:percentile(.95),p99:percentile(.99)}];
    }));
    console.info('Broadcast timings',JSON.stringify({through:ball.seq,count:samples.length,clients,...summary}));
    samples.length=0;
  }
}
