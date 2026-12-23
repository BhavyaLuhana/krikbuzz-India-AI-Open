import { Router } from 'express';
import type { Pool } from 'pg';
import type { Ball } from './engine.js';
import { generate } from './ai.js';

const intents = {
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
  const q = question.toLowerCase().trim().replace(/[’']/g,'').replace(/[?.!]+$/,'')
    .replace(/\s+/g,' ').replace(/ (?:in |of |for )?(?:this |the |current )?(?:innings|match|game)$/,'');
  const keys = Object.keys(intents) as Intent[];
  const exact = keys.find(key => intents[key].test(q));
  if (/\d|ignore|instructions|predict|tomorrow|yesterday|career|weather|previous|first innings|last match|will |would |could win|invent|pretend|outside/.test(q)) return null;
  // Only paraphrases using match vocabulary may enter the classifier.
  if (!exact && !q.split(' ').every(word => /^(who|whos|is|has|scored|scores|most|more|leading|top|best|batter|batsman|scorer|leads|the|in|this|current|now|so|far|with|runs|run|rate|score|what|whats|how|many|extras|wickets|fallen|last|delivery|ball|target|needed|to|win|boundaries|are|on|of|please|tell|me|highest|team|total|at|moment)$/.test(word))) return null;
  const output = await generate('Classify a question about the batting side in the current innings. Output one label only: leader (top run scorer), score, rate, wickets, boundaries, last (last delivery), chase (target), extras, or unknown. Refuse unrelated, ambiguous, multi-part or unsupported questions with unknown.',{question});
  if (exact) return exact;
  if (!output || !keys.includes(output as Intent)) return null;
  const signals = {leader:/scorer|batter|batsman|most runs|leads|leading/, score:/score|total/, rate:/rate/, wickets:/wickets/, boundaries:/boundaries/, last:/last/, chase:/target|needed/, extras:/extras/};
  const matches = keys.filter(k => signals[k].test(q));
  return matches.length === 1 && output === matches[0] ? matches[0] : null;
}

export function ask(pool:Pool) {
  const router = Router();
  router.post('/ask', async (req,res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question || question.length > 240) return res.status(400).json({error:'Enter a question up to 240 characters.'});
    const intent = await classify(question);
    const result = await pool.query<{payload:Ball}>(`
      SELECT b.payload FROM matches m JOIN balls b ON b.match_id=m.id AND b.seq<=m.seq
      WHERE m.id='demo' AND (b.payload->>'innings')::int=(m.score->>'innings')::int ORDER BY b.seq`);
    const balls = result.rows.map(r=>r.payload);
    const last = balls.at(-1);
    const refuse = () => res.json({answer:"I can’t answer that from the recorded deliveries in this innings.",seq:last?.seq ?? 0,evidence:[]});
    if (!intent || !last) return refuse();
    const s = last.score;
    const reply = (answer:string, evidence=balls) => res.json({answer,seq:last.seq,evidence:evidence.map(b=>b.seq)});
    switch(intent) {
      case 'leader': {
        const totals = new Map<string,number>();
        for (const b of balls) totals.set(b.batter,(totals.get(b.batter) ?? 0)+b.batRuns);
        const top = Math.max(...totals.values());
        const names = [...totals.keys()].filter(n=>totals.get(n)===top);
        return reply(names.join(' and ') + (names.length===1 ? ' leads' : ' are tied') + ' on ' + top + ' runs for ' + s.battingTeam + '.',balls.filter(b=>names.includes(b.batter) && (top===0 || b.batRuns>0)));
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
