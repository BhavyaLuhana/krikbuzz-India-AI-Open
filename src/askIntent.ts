import { generate } from './ai.js';
import { normalizeQuestion } from './askLanguage.js';

// Every local rule matches the entire request, never a keyword inside a longer command.
const patterns = {
  pair: /^(?:who(?: is| are)? (?:currently |now )?(?:batting|at the crease|at the wicket|out in the middle|the (?:current )?(?:batters|batsmen))|(?:the )?(?:current )?(?:batting pair|batters at the crease)|which (?:batters|batsmen) are batting)$/,
  team: /^(?:(?:which|what) (?:team|side) is (?:currently )?(?:batting|at the crease)|(?:the )?(?:current )?batting (?:side|team))$/,
  strike: /^(?:who(?: is)? (?:currently )?(?:on strike|the striker|facing(?: the ball)?)|who has (?:the )?strike|striker)$/,
  nonStriker: /^(?:who is (?:the )?(?:non ?striker|at the other end|(?:at|on) the non strikers? end|off strike)|(?:the )?non ?striker)$/,
  figures: /^(?:how many runs (?:has|have|did) (?:each|both|every) (?:batter|batsman|batters|batsmen) scored?|(?:individual |batter |batting )scores|(?:batting )?scorecard|runs (?:by|per|for each) batter|what are the (?:individual|batting) scores)$/,
  bowler: /^(?:who(?: is)? (?:currently )?(?:bowling(?: (?:in )?this over)?|the (?:current )?bowler|delivering this over)|who has the ball|(?:current )?bowler)$/,
  recent: /^(?:(?:what were|what happened (?:in|on)|show(?: me)?|list) )?(?:the )?(?:last|past) six (?:balls|deliveries)$/,
  sixes: /^(?:who (?:has )?(?:hit|scored|hits) (?:the )?most (?:sixes|maximums)|who has (?:the )?most sixes|most sixes)$/,
  leader: /^(?:who(?: is)? (?:the )?(?:(?:top|highest|leading) (?:run )?scorer|leading run getter|leading|(?:has )?scored (?:the )?most runs|has (?:the )?most runs|leads|leads the scoring)|(?:the )?(?:top|highest|leading) (?:run )?scorer|which (?:batter|batsman|player) has (?:scored )?(?:the )?most runs)$/,
  score: /^(?:(?:what(?: is)? )?(?:the )?(?:current |live |match |team )?(?:score|total|total score)|how many runs (?:have (?:they|we) scored|are on the board)|what is on the board|how many runs have been scored)$/,
  rate: /^(?:(?:what is )?(?:the )?(?:current )?(?:run rate|crr)|how fast are (?:they|we) scoring|how many runs per over|(?:what is )?(?:the )?scoring rate)$/,
  required: /^(?:(?:what is )?(?:the )?(?:required run rate|required rate|asking rate|rrr)|how fast (?:do they|must they) (?:need to )?score|what run rate (?:is (?:needed|required)|do they need)(?: to win)?)$/,
  remaining: /^(?:(?:how many )?(?:legal )?(?:balls|deliveries) (?:(?:are )?(?:left|remaining)|remain)|how many balls (?:do they|do we) have left)$/,
  overRuns: /^(?:(?:how many )?runs (?:(?:have been |were )?scored )?(?:in |from |off )?this over|how many runs (?:have they scored|did they score|came) (?:in |off |from )?this over|what is the score (?:in |for )?this over)$/,
  wickets: /^(?:(?:how many )?wickets(?: have fallen| lost| down| are down| have they lost| did they lose)?|(?:the )?wicket count)$/,
  boundaries: /^(?:how many )?(?:boundaries|fours and sixes)(?: have been hit| have they hit)?$/,
  last: /^(?:what happened (?:on |in )?(?:the )?|what was (?:the )?)?(?:last|latest) (?:ball|delivery)$/,
  chase: /^(?:how many (?:more )?runs (?:(?:are )?(?:needed|required)|do (?:they|we) need)(?: to win)?|(?:what is )?(?:the )?(?:chase )?target|(?:what|how much) do they need to win)$/,
  extras: /^(?:how many )?extras(?: have been bowled| have been conceded)?$/,
};
export type Intent = keyof typeof patterns;
const labels = Object.keys(patterns) as Intent[];

// For less predictable word order, limit each semantic candidate to one topic.
// A generic word such as "runs" alone cannot choose among score, chase or leader.
const topics: Record<Intent, [string, RegExp, string]> = {
  pair: ['current batting pair', /\b(batting|crease|batters|batsmen)\b/, 'batting crease pair batters batsmen middle out playing'],
  team: ['batting team', /\b(team|side)\b.*\bbatting\b|\bbatting (team|side)\b/, 'batting team side'],
  strike: ['striker', /\b(strike|striker|facing)\b/, 'strike striker facing ball has taking'],
  nonStriker: ['non-striker', /\b(non ?striker|other end)\b/, 'non striker nonstriker other end'],
  figures: ['individual batter totals', /\b(each|individual|per batter)\b/, 'each individual per batter batters runs scored scores batting'],
  bowler: ['current bowler', /\b(bowler|bowling)\b/, 'bowler bowling delivering over ball'],
  recent: ['last six deliveries', /\b(last|past) six (balls|deliveries)\b/, 'last past six balls deliveries happened outcomes'],
  sixes: ['leader by sixes', /\bmost sixes\b/, 'most sixes hit hits player batter batsman'],
  leader: ['top run scorer', /\b(scorer|most runs|leads|leading)\b/, 'runs leading leads scorer most highest top batter batsman player scored scoring run'],
  score: ['team total', /\b(score|total|board)\b/, 'score total team side live board runs scored'],
  rate: ['current run rate', /\b(rate|pace|crr)\b/, 'rate run scoring pace crr going'],
  required: ['required rate', /\b(required|asking|needed)\b.*\brate\b|\brate\b.*\b(required|needed)\b/, 'rate run needed required asking chase win'],
  remaining: ['remaining legal balls', /\b(balls|deliveries)\b.*\b(left|remain|remaining)\b/, 'balls legal deliveries remain left remaining'],
  overRuns: ['latest over total', /\bover\b.*\bruns\b|\bruns\b.*\bover\b/, 'over runs scored off from'],
  wickets: ['wickets lost', /\bwickets\b/, 'wickets lost fallen down count gone'],
  boundaries: ['boundary count', /\bboundaries\b/, 'boundaries hit scored count'],
  last: ['last ball outcome', /\b(last|latest) (ball|delivery)\b/, 'last latest ball delivery happened outcome'],
  chase: ['target and runs needed', /\b(target|needed|required|need)\b/, 'target runs more chase needed required need win'],
  extras: ['extra runs', /\bextras\b/, 'extras conceded given count runs'],
};
const neutral = new Set('what which who how many tell us show give explain about list name find share detail update me you the a an is are do has have been this match innings current at in of for on by with to they currently right now'.split(' '));
const instruction = 'Classify one current-innings cricket question. Output only the exact label or unknown. Return unknown for ambiguous, unrelated, speculative, multi-part or unsupported requests. ' +
  labels.map(id=>id+' = '+topics[id][0]).join('; ');

type Provider = (question:string) => Promise<string|null>;
const gemini:Provider = question => generate(instruction,{question});

export async function classify(question:string, provider:Provider = gemini):Promise<Intent|null> {
  const q = normalizeQuestion(question);
  if (!q) return null;
  const exact = labels.filter(key=>patterns[key].test(q));
  if (exact.length) return exact.length===1 ? exact[0] : null;

  // Do not classify yes/no claims or two questions joined by voice dictation.
  if (/^(?:are|is|did|does|has|have|will)\b/.test(q) ||
      (q.match(/\b(?:who|which|how|what)\b/g)?.length ?? 0) > 1) return null;
  const words = q.split(' ');
  const candidates = labels.filter(id=>{
    const [,signal,vocabulary] = topics[id];
    if (!signal.test(q)) return false;
    const allowed = vocabulary.split(' ');
    return words.every(w=>neutral.has(w) || allowed.includes(w));
  });
  if (candidates.length !== 1) return null;
  try {
    const output = await provider(q);
    return output === candidates[0] ? candidates[0] : null;
  } catch { return null; }
}
