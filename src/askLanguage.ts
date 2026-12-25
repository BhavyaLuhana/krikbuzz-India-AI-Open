// Correct only cricket vocabulary. Don't fuzzy-match player names or arbitrary sentences.
const vocabulary = [
  'current','currently','batting','batters','batter','batsman','batsmen','bowler','bowling',
  'crease','striker','strike','scorer','score','scoring','highest','leading','wickets','wicket',
  'overs','balls','deliveries','delivery','extras','boundaries','target','required','remaining',
  'facing','sixes','innings','individual','fours','needed','scored'
];
const known = new Set([...vocabulary, 'scores','over','ball','rates','betting','better',
  'bowled','batted','first','last','next','previous','future','predict','match','running','bowlers','sides','strikers','scorers','bowls','goals']);
const common: Record<string,string> = {
  whos:'who is',whats:'what is',hows:'how is',
  wht:'what',wat:'what',wats:'what is',pls:'please',plz:'please',
  currenlty:'currently',currantly:'currently',curently:'currently',bating:'batting',battin:'batting',
  runrate:'run rate',scoreboard:'score',wkts:'wickets',wkt:'wicket',
};

// One missing, extra or transposed letter. No arbitrary substitutions:
// "betting" and "batting" must never be treated as equivalent.
function near(a:string,b:string) {
  if (Math.abs(a.length-b.length)>1) return false;
  if (a.length>b.length) return near(b,a);
  let i=0;
  while (i<a.length && a[i]===b[i]) i++;
  if (a.length<b.length) return a.slice(i)===b.slice(i+1);
  return i+1<a.length && a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2);
}

export function normalizeQuestion(question:string):string|null {
  if (!question || question.length>240) return null;
  const raw = question.normalize('NFKC').toLowerCase()
    .replace(/[\u200b-\u200d\u2060\ufeff]/g,'')
    .replace(/[’']/g,'').replace(/[\s?.!]+$/,'').trim()
    .replace(/^(?:hey |hi )?krikbuzz[, ]+/, '')
    .replace(/\b(run|non)[-‐‑](rate|strikers?)\b/g,'$1 $2')
    .replace(/,\s*/g,' ').replace(/\s+/g,' ')
    .replace(/\b6 (balls|deliveries)\b/g,'six $1').replace(/\b6s\b/g,'sixes');
  if (!/^[a-z ]+$/.test(raw) || raw.split(' ').length>30) return null;
  let fixes=0;
  const words = raw.split(' ').map(word=>{
    if (Object.hasOwn(common,word)) return common[word];
    if (known.has(word) || word.length<4 || word.length>13 || fixes>=2) return word;
    const choices = vocabulary.filter(candidate=>near(word,candidate));
    if (choices.length!==1) return word;
    fixes++;
    return choices[0];
  });
  return words.join(' ')
    .replace(/^(?:please )?(?:(?:can|could|would) you (?:please )?)?(?:(?:tell|show|give) me )?(?:please )?/, '')
    .replace(/ please$/, '')
    .replace(/ (?:right now|now|at the moment|so far|as of now|currently)$/, '')
    .replace(/ (?:in |of |for )?(?:this |the |current |the current )?(?:innings|match|game)$/, '')
    .replace(/ (?:right now|now|at the moment|so far|as of now)$/, '')
    .replace(/^(who (?:is|are)) (?:the )?current(?:ly)? batting$/, '$1 currently batting')
    .trim();
}
