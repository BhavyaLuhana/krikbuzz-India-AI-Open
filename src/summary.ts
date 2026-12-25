import { generate, lines } from './ai.js';
import { inningsEnded, type Ball } from './engine.js';

export interface Summary {
  innings:number;
  seq:number;
  team:string;
  summary:string;
  source:'gemini'|'fallback';
  highlights:{seq:number|null; text:string}[];
}

const prompt = 'Edit a cricket innings recap. Choose the most informative supporting fact by its focus key ' +
  '(batting, boundaries, extras or momentum). Pick three distinct delivery seq numbers that tell the story, ' +
  'prioritising turning points. Return only JSON like {"focus":"batting","highlights":[1,2,3]}.';

function select(raw:string|null, balls:Ball[], facts:Record<string,string>) {
  if (!raw) return;
  const choice = JSON.parse(raw);
  if (!choice || typeof choice.focus !== 'string' || !Object.hasOwn(facts,choice.focus) ||
      !Array.isArray(choice.highlights) || choice.highlights.length !== 3 ||
      new Set(choice.highlights).size !== 3) return;
  const selected = balls.filter(b => choice.highlights.includes(b.seq));
  if (selected.length === 3) return {fact:facts[choice.focus], selected};
}

function count(n:number, word:string) {
  return n+' '+word+(n===1?'':word==='six'?'es':'s');
}

export async function buildSummary(balls:Ball[], model:typeof generate = generate):Promise<Summary|null> {
  const last = balls.at(-1);
  if (!last || !inningsEnded(last.score)) return null;
  const {battingTeam:team, runs, wickets, overs, target, bowlingTeam} = last.score;
  const outcome = target === null ? bowlingTeam+' need '+(runs+1)+' to win.'
    : runs >= target ? team+' won by '+count(10-wickets,'wicket')+'.'
    : runs === target-1 ? 'The match ended in a tie.'
    : bowlingTeam+' won by '+count(target-1-runs,'run')+'.';
  const totals = new Map<string,number>();
  const overRuns = new Map<number,number>();
  let fours = 0, sixes = 0, extras = 0, legal = 0, total = 0, outs = 0;
  for (const [i,b] of balls.entries()) {
    legal += Number(b.legal);
    total += b.batRuns+b.extras;
    outs += Number(b.wicket);
    if (b.innings !== last.innings || b.matchId !== last.matchId || b.score.innings !== b.innings ||
        b.seq !== last.seq-balls.length+1+i || legal !== b.score.legalBalls ||
        total !== b.score.runs || outs !== b.score.wickets || (b !== last && inningsEnded(b.score))) return null;
    totals.set(b.batter,(totals.get(b.batter) ?? 0)+b.batRuns);
    overRuns.set(b.over,(overRuns.get(b.over) ?? 0)+b.batRuns+b.extras);
    fours += Number(b.batRuns===4);
    sixes += Number(b.batRuns===6);
    extras += b.extras;
  }
  const [name,top] = [...totals].sort((a,b)=>b[1]-a[1])[0];
  const [over,peak] = [...overRuns].sort((a,b)=>b[1]-a[1])[0];
  const facts = {
    batting: name+' scored '+count(top,'run')+' off the bat.',
    boundaries: 'The innings featured '+count(fours,'four')+' and '+count(sixes,'six')+'.',
    extras: bowlingTeam+' conceded '+count(extras,'extra')+'.',
    momentum: 'Over '+(over+1)+' yielded '+count(peak,'run')+'.',
  };
  const headline = team+' finished on '+runs+'/'+wickets+' in '+overs+' overs.';
  let pick;
  if (balls.length >= 3) {
    const deliveries = balls.map(({seq,over,batter,bowler,batRuns,extras,extraType,wicket}) =>
      ({seq,over:over+1,batter,bowler,batRuns,extras,extraType,wicket}));
    try {
      pick = select(await model(prompt,{headline,outcome,facts,deliveries},5000,'summary'),balls,facts);
    } catch { /* Invalid JSON or unavailable provider. Use only recorded facts. */ }
  }
  const rank = (b:Ball) => b === last ? 10 : b.wicket ? 8 : b.batRuns+b.extras;
  const selected = pick?.selected ?? [...balls].sort((a,b)=>rank(b)-rank(a)).slice(0,3).sort((a,b)=>a.seq-b.seq);
  const highlights:Summary['highlights'] = selected.map(b => ({
    seq:b.seq,text:'Over '+(b.over+1)+' · '+lines(b)[0]+' ('+b.score.runs+'/'+b.score.wickets+')'
  }));
  // A very low target can be chased in one or two balls.
  if (highlights.length < 3) highlights.push({seq:null,text:facts.extras});
  if (highlights.length < 3) highlights.push({seq:null,text:facts.boundaries});
  return {innings:last.innings,seq:last.seq,team,source:pick?'gemini':'fallback',
    summary:[headline,pick?.fact ?? facts.batting,outcome].join(' '),highlights};
}
