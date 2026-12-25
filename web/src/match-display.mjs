// Wides and no-balls get their own buttons but leave the legal-ball slots intact.
export function currentOver(balls, innings) {
  const current = balls.filter(ball => ball.innings === innings);
  const over = current.reduce((highest,b)=>Math.max(highest,b.over),-1);
  const deliveries = current.filter(ball => ball.over === over);
  return {balls: deliveries, remaining: Math.max(0, 6 - deliveries.filter(ball => ball.legal).length)};
}

export function motionFor(ball) {
  if (ball.wicket) return 'wicket';
  if (ball.batRuns === 6) return 'six';
  if (ball.batRuns === 4) return 'four';
  return 'delivery';
}
