const key = 'krikbuzz.scorecard.demo.v1';
const integer = n => Number.isSafeInteger(n) && n >= 0;
function validScore(s) {
  return s && integer(s.innings) && s.innings > 0 && integer(s.runs) &&
    integer(s.wickets) && s.wickets <= 10 && integer(s.legalBalls) && s.legalBalls <= 30 &&
    typeof s.overs === 'string' && Number.isFinite(s.runRate) &&
    typeof s.battingTeam === 'string' && typeof s.bowlingTeam === 'string' &&
    (s.target === null || integer(s.target));
}

// Never promote partial history to a complete offline scorecard.
function complete({score, seq, balls}) {
  if (!validScore(score) || !integer(seq) || !Array.isArray(balls) ||
      !balls.length || balls.length > 500 || balls.at(-1)?.seq !== seq) return false;
  let innings = score.innings - (score.innings % 2 === 0 ? 1 : 0);
  let runs = 0, legal = 0, wickets = 0;
  for (const [index, b] of balls.entries()) {
    if (b?.matchId !== 'demo' || b.type !== 'ball' || !integer(b.seq) ||
        b.seq !== seq - balls.length + index + 1 || !validScore(b.score) ||
        b.score.innings !== b.innings || !integer(b.over) || !integer(b.batRuns) ||
        !integer(b.extras) || typeof b.legal !== 'boolean' || typeof b.wicket !== 'boolean' ||
        typeof b.batter !== 'string' || typeof b.bowler !== 'string' ||
        (b.commentary != null && typeof b.commentary !== 'string')) return false;
    if (b.innings !== innings) {
      if (innings % 2 !== 1 || b.innings !== innings + 1 || (legal < 30 && wickets < 10)) return false;
      innings++;
      runs = legal = wickets = 0;
    }
    runs += b.batRuns + b.extras;
    legal += Number(b.legal);
    wickets += Number(b.wicket);
    if (b.score.runs !== runs || b.score.legalBalls !== legal || b.score.wickets !== wickets) return false;
  }
  return innings === score.innings && runs === score.runs && legal === score.legalBalls && wickets === score.wickets;
}

export function readCard(storage) {
  try {
    const card = JSON.parse((storage ?? localStorage).getItem(key));
    if (card && integer(card.savedAt) && card.savedAt <= 8640000000000000 && complete(card)) return card;
  } catch { /* Storage can be disabled or contain invalid data. */ }
  return null;
}

export function saveCard({score, seq, balls}, storage) {
  try {
    if (!complete({score, seq, balls})) return null;
    const card = {score, seq, balls, savedAt: Date.now()};
    const store = storage ?? localStorage;
    const previous = readCard(store);
    if (previous && previous.seq > seq) return previous;
    store.setItem(key, JSON.stringify(card));
    return card;
  } catch { return null; }
}
