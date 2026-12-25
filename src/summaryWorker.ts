import type { Pool } from 'pg';
import { inningsEnded, type Ball, type Score } from './engine.js';
import { buildSummary } from './summary.js';
import { saveSummary } from './summaryStore.js';

// The match head and last persisted recap form a durable work cursor.
// On first installation only seed the two innings shown by the public API.
export function startSummaries(pool:Pool, publish:(frame:object)=>void, hasAudience:()=>boolean) {
  let running = false, requested = false, stopped = false;
  let retry:NodeJS.Timeout | undefined;

  async function drain() {
    if (running || stopped) return;
    running = true;
    try {
      while (requested && !stopped) {
        requested = false;
        const {rows:[{score,latest}]} = await pool.query<{score:Score; latest:number|null}>(`
          SELECT score, (SELECT max(innings) FROM innings_summaries WHERE match_id='demo') AS latest
          FROM matches WHERE id='demo'`);
        const end = score.innings - Number(!inningsEnded(score));
        for (let i = (latest ?? Math.max(0,end-2))+1; i <= end && !stopped; i++) {
          const {rows} = await pool.query<{payload:Ball}>(`
            SELECT payload FROM balls WHERE match_id='demo'
              AND (payload->>'innings')::int=$1 ORDER BY seq`,[i]);
          const live = i === end && hasAudience();
          const summary = await buildSummary(rows.map(row=>row.payload),live ? undefined : async()=>null);
          if (!summary) throw new Error('Incomplete innings history');
          if (stopped) return;
          if (await saveSummary(pool,summary) && !stopped) {
            publish({type:'summary',seq:summary.seq,summary});
          }
        }
      }
    } catch (error) {
      if (!stopped) {
        console.warn('Innings summary will retry',error instanceof Error ? error.name : 'unknown');
        retry = setTimeout(wake,5000);
      }
    } finally { running = false; }
  }
  function wake() {
    clearTimeout(retry);
    requested = true;
    void drain();
  }
  return {
    wake,
    onBall(ball:Ball) { if (inningsEnded(ball.score)) wake(); },
    stop() { stopped = true; clearTimeout(retry); },
  };
}
