import { Router } from 'express';
import type { Pool } from 'pg';
import { crease, type Ball } from './engine.js';
import { generate } from './ai.js';

const intents = {
  pair: /^(?:who(?: is|s| are)? (?:currently |now )?(?:batting|at the crease|at the wicket|the (?:current )?batters)|(?:current )?batting pair)$/,
  strike: /^(?:who(?: is|s)? (?:currently )?(?:on strike|the striker|facing)|who has (?:the )?strike|striker)$/,
  figures: /^(?:how many runs (?:has|have|did) (?:each|both|every) (?:batter|batsman|batters|batsmen) scored?|(?:individual |batter |batting )scores|(?:batting )?scorecard|runs (?:by|per|for each) batter)$/,
  bowler: /^(?:who(?: is|s)? (?:currently )?(?:bowling(?: (?:in )?this over)?|the (?:current )?bowler)|(?:current )?bowler)$/,
  recent: /^(?:(?:what were|what happened (?:in|on)|show(?: me)?|list) )?(?:the )?(?:last|past) six (?:balls|deliveries)$/,
  sixes: /^(?:who (?:has )?(?:hit|scored|hits) (?:the )?most (?:sixes|6s)|who has (?:the )?most sixes|most sixes)$/,
  leader: /^(?:who(?: is|s)? (?:the )?(?:top scorer|highest scorer|leading scorer|leading|scored (?:the )?most runs|has (?:the )?most runs|leads)|(?:the )?(?:top|highest|leading) scorer)$/,
  score: /^(?:(?:what(?: is|s)?|show me) )?(?:the )?(?:current |live |match )?score(?: now)?$/,
  rate: /^(?:what(?: is|s)? )?(?:the )?(?:current )?(?:run rate|crr)$/,
  wickets: /^(?:how many )?wickets(?: have fallen| lost| so far)?$/,
  boundaries: /^(?:how many )?(?:boundaries|fours and sixes)(?: so far)?$/,
  last: /^(?:what happened (?:on |in )?(?:the )?)?(?:last (?:ball|delivery))$/,
  chase: /^(?:how many runs (?:are )?(?:needed|required)(?: to win)?|(?:what(?: is|s)? )?(?:the )?(?:chase )?target)$/,
  extras: /^(?:how many )?extras(?: so far)?$/,
};
type Intent = keyof typeof intents;

async function classify(question:string):Promise<Intent | null> {
  // Voice and keyboard edits can leave invisible format characters in an English question.
  const q = question.toLowerCase().replace(/[\u200b-\u200d\u2060\ufeff]/g, '').trim().replace(/[’']/g,'').replace(/[\s?.!]+$/,'')
    .replace(/\s+/g,' ').replace(/ (?:in |of |for )?(?:this |the |current )?(?:innings|match|game)$/,'');
  const normalized = q.replace(/^(?:please |tell me )/, '').replace(/ (?:right now|now|at the moment|so far)$/, '')
    .replace(/\b6 (balls|deliveries)$/, 'six $1');
  // Editing "who is the top scorer" can leave the article before "currently batting".
  if (/^who(?: is|s| are) (?:the )?(?:currently|currenly) batting$/.test(normalized)) return 'pair';
  const keys = Object.keys(intents) as Intent[];
  const exact = keys.find(key => intents[key].test(normalized));
  if (exact) return exact;
  if (/\d|ignore|instructions|predict|tomorrow|yesterday|career|weather|previous|first innings|last match|will |would |could win|invent|pretend|outside/.test(q)) return null;
  // Only paraphrases using match vocabulary may enter the classifier.
  if (!q.split(' ').every(word => /^(who|whos|is|has|scored|scores|most|more|leading|top|best|batter|batsman|scorer|leads|the|in|this|current|now|so|far|with|runs|run|rate|score|what|whats|how|many|extras|wickets|fallen|last|delivery|ball|target|needed|to|win|boundaries|are|on|of|please|tell|me|highest|team|total|at|moment|right|currently|batting|batters|pair|crease|strike|striker|facing|bowler|bowling|over|deliveries|six|balls|sixes|hit|each|individual|by|per|show|give|can|you|us)$/.test(word))) return null;
  const signals: Record<Intent, RegExp> = {
    pair: /\b(?:batting|crease|pair|batters)\b/,
    strike: /\b(?:striker|strike|facing)\b/,
    figures: /\b(?:each|individual|per batter|by batter)\b/,
    bowler: /\b(?:bowler|bowling)\b/,
    recent: /\blast six (?:balls|deliveries)\b/,
    sixes: /\bmost sixes\b/,
    leader: /\b(?:scorer|most runs|leads|leading|best batter)\b/,
    score: /\b(?:score|total)\b/,
    rate: /\brate\b/,
    wickets: /\bwickets\b/,
    boundaries: /\bboundaries\b/,
    last: /\blast (?:ball|delivery)\b/,
    chase: /\b(?:target|needed)\b/,
    extras: /\bextras\b/,
  };
  const matches = keys.filter(k => signals[k].test(q));
  if (matches.length !== 1) return null;
  const output = await generate('Classify one current-innings question. Output one label only: pair (batting pair), strike (striker), figures (individual runs), bowler (current bowler), recent (last six deliveries), sixes (most sixes), leader (top run scorer), score, rate, wickets, boundaries, last (last delivery), chase (target), extras, or unknown. Refuse unrelated, ambiguous, multi-part or unsupported questions with unknown.',{question});
  return output === matches[0] ? matches[0] : null;
}

export function ask(pool:Pool) {
  const router = Router();
  router.post('/ask', async (req,res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question || question.length > 240) return res.status(400).json({error:'Enter a question up to 240 characters.'});
    const intent = await classify(question);
    const result = await pool.query<{payload:Ball; striker:number; non_striker:number}>(`
      SELECT b.payload, m.striker, m.non_striker FROM matches m JOIN balls b ON b.match_id=m.id AND b.seq<=m.seq
      WHERE m.id='demo' AND (b.payload->>'innings')::int=(m.score->>'innings')::int ORDER BY b.seq`);
    const balls = result.rows.map(r=>r.payload);
    const last = balls.at(-1);
    const refuse = () => res.json({answer:"I can’t answer that from the recorded deliveries in this innings.",seq:last?.seq ?? 0,evidence:[]});
    if (!intent || !last) return refuse();
    const s = last.score;
    const reply = (answer:string, evidence=balls) => res.json({answer,seq:last.seq,evidence:evidence.map(b=>b.seq)});
    const {striker, non_striker} = result.rows[0];
    const active = crease(s, striker, non_striker);
    const totals = new Map<string,number>();
    for (const b of balls) totals.set(b.batter,(totals.get(b.batter) ?? 0)+b.batRuns);
    if (active) {
      for (const name of [active.batter, active.partner]) if (!totals.has(name)) totals.set(name,0);
    }
    switch(intent) {
      case 'pair':
      case 'strike':
      case 'bowler': {
        if (!active) return reply('The innings has ended. Nobody is currently batting or bowling.', [last]);
        if (intent === 'bowler') return reply(active.bowler+' is bowling over '+(Math.floor(s.legalBalls/6)+1)+' for '+s.bowlingTeam+'.',[last]);
        if (intent === 'strike') return reply(active.batter+' is on strike.',[last]);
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
      case 'score': return reply(s.battingTeam+' are '+s.runs+'/'+s.wickets+' after '+s.overs+' overs.');
      case 'rate': return reply('Current run rate: '+s.runRate.toFixed(2)+' runs per over.');
      case 'wickets': return reply(s.wickets+' wickets down.',balls.filter(b=>b.wicket));
      case 'boundaries': return reply(balls.filter(b=>b.batRuns===4).length+' fours and '+balls.filter(b=>b.batRuns===6).length+' sixes.',balls.filter(b=>b.batRuns>=4));
      case 'extras': return reply(balls.reduce((n,b)=>n+b.extras,0)+' extras this innings.',balls.filter(b=>b.extras));
      case 'last': return reply(last.bowler+' to '+last.batter+' — '+(last.wicket?'wicket':(last.batRuns+last.extras)+' runs'+(last.extraType?' ('+last.extraType+')':''))+'.',[last]);
      case 'chase': return s.target===null ? refuse() : reply('Target '+s.target+'. '+Math.max(0,s.target-s.runs)+' needed from '+(30-s.legalBalls)+' legal balls.');
    }
  });
  return router;
}
