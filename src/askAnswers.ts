import type { Pool } from 'pg';
import { crease, type Ball } from './engine.js';
import type { Intent } from './askIntent.js';

export async function answerFor(pool:Pool,intent:Intent|null):Promise<{answer:string,seq:number,evidence:number[]}> {
  const result = await pool.query<{payload:Ball; striker:number; non_striker:number; head:number}>(`
    SELECT b.payload, m.seq AS head, m.striker, m.non_striker FROM matches m JOIN balls b ON b.match_id=m.id AND b.seq<=m.seq
    WHERE m.id=$1 AND (b.payload->>'innings')::int=(m.score->>'innings')::int ORDER BY b.seq${intent === null ? ' DESC LIMIT 1' : ''}`, ['demo']);
  const balls = result.rows.map(r=>r.payload);
  const last = balls.at(-1);
  const refuse = () => ({answer:"I can’t answer that from the recorded deliveries in this innings.",seq:last?.seq ?? 0,evidence:[]});
  if (!intent || !last) return refuse();
  // A stale tail or gap makes aggregate figures unreliable.
  const head = result.rows[0].head;
  if ((head != null && head !== last.seq) ||
      balls.some((b,i)=>b.seq !== last.seq - balls.length + i + 1)) return refuse();
  const s = last.score;
  const reply = (answer:string, evidence=balls) => ({answer,seq:last.seq,evidence:evidence.map(b=>b.seq)});
  const evidenceOrLast = (evidence:Ball[]) => evidence.length ? evidence : [last];
  const {striker, non_striker} = result.rows[0];
  const active = crease(s, striker, non_striker);
  const remaining = active ? Math.max(0,30-s.legalBalls) : 0;
  const totals = new Map<string,number>();
  for (const b of balls) totals.set(b.batter,(totals.get(b.batter) ?? 0)+b.batRuns);
  if (active) {
    for (const name of [active.batter, active.partner]) if (name && !totals.has(name)) totals.set(name,0);
  }
  switch(intent) {
    case 'pair':
    case 'nonStriker':
    case 'strike':
    case 'bowler': {
      if (!active) return reply('The innings has ended. Nobody is currently batting or bowling.', [last]);
      if (intent === 'bowler') return active.bowler ? reply(active.bowler+' is bowling over '+(Math.floor(s.legalBalls/6)+1)+' for '+s.bowlingTeam+'.',[last]) : refuse();
      if (intent === 'nonStriker') return active.partner ? reply(active.partner+' is at the other end.',[last]) : refuse();
      if (intent === 'strike') return active.batter ? reply(active.batter+' is on strike.',[last]) : refuse();
      if (!active.batter || !active.partner) return refuse();
      return reply(s.battingTeam+' — '+active.batter+' ('+totals.get(active.batter)+') on strike and '+active.partner+' ('+totals.get(active.partner)+') at the other end.');
    }
    case 'figures': return reply(s.battingTeam+' — '+[...totals].map(([name,runs])=>name+' '+runs).join(', ')+'.');
    case 'recent': {
      const recent = balls.slice(-6);
      const outcomes = recent.map(b => b.wicket ? 'W' : (b.batRuns+b.extras)+(b.extraType ? ' ('+b.extraType+')' : ''));
      return reply('Last '+recent.length+(recent.length===1?' delivery':' deliveries')+' in order — '+outcomes.join(' · ')+'.',recent);
    }
    case 'sixes': {
      const hits = balls.filter(b=>b.batRuns===6);
      if (!hits.length) return reply('Nobody has hit a six this innings.');
      const counts = new Map<string,number>();
      for (const b of hits) counts.set(b.batter,(counts.get(b.batter) ?? 0)+1);
      const top = Math.max(...counts.values());
      const leaders = [...counts.keys()].filter(name=>counts.get(name)===top);
      return reply(leaders.join(' and ')+(leaders.length===1?' leads':' are tied')+' with '+top+(top===1?' six.':' sixes.'),hits.filter(b=>leaders.includes(b.batter)));
    }
    case 'leader': {
      const top = Math.max(...totals.values());
      const names = [...totals.keys()].filter(n=>totals.get(n)===top);
      return reply(names.join(' and ') + (names.length===1 ? ' leads' : ' are tied') + ' on ' + top + (top===1 ? ' run for ' : ' runs for ') + s.battingTeam + '.',balls.filter(b=>names.includes(b.batter) && (top===0 || b.batRuns>0)));
    }
    case 'score': return reply(s.battingTeam+' are '+s.runs+'/'+s.wickets+' after '+s.overs+' overs.',[last]);
    case 'rate': return reply('Current run rate: '+s.runRate.toFixed(2)+' runs per over.',[last]);
    case 'wickets': return reply(s.wickets+' wickets down.',evidenceOrLast(balls.filter(b=>b.wicket)));
    case 'boundaries': return reply(balls.filter(b=>b.batRuns===4).length+' fours and '+balls.filter(b=>b.batRuns===6).length+' sixes.',evidenceOrLast(balls.filter(b=>b.batRuns===4 || b.batRuns===6)));
    case 'extras': return reply(balls.reduce((n,b)=>n+b.extras,0)+' extras this innings.',evidenceOrLast(balls.filter(b=>b.extras)));
    case 'last': return reply(last.bowler+' to '+last.batter+' — '+(last.wicket?'wicket':(last.batRuns+last.extras)+' runs'+(last.extraType?' ('+last.extraType+')':''))+'.',[last]);
    case 'chase': {
      if (s.target === null) return refuse();
      if (s.runs >= s.target) return reply('Target '+s.target+'. '+s.battingTeam+' reached the target.');
      if (!active) {
        const short = s.target-s.runs;
        return reply('Target '+s.target+'. The chase has ended. '+(short === 1 ? 'The scores are tied.' : s.battingTeam+' fell '+short+' runs short of the target.'));
      }
      return reply('Target '+s.target+'. '+(s.target-s.runs)+' needed from '+remaining+' legal balls.');
    }
    case 'remaining': return reply(remaining+(remaining===1?' legal ball remaining.':' legal balls remaining.'),[last]);
    case 'required': {
      if (s.target === null || !active || remaining === 0) return refuse();
      return reply('Required run rate: '+((s.target-s.runs)*6/remaining).toFixed(2)+' runs per over.',[last]);
    }
    case 'team': return reply(active ? s.battingTeam+' are batting.' : 'The innings has ended. '+s.battingTeam+' were batting.',[last]);
    case 'overRuns': {
      const over = balls.filter(b=>b.over===last.over);
      const runs = over.reduce((n,b)=>n+b.batRuns+b.extras,0);
      return reply('Over '+(last.over+1)+' produced '+runs+(runs===1?' run.':' runs.'),over);
    }
  }
  return refuse();
}
