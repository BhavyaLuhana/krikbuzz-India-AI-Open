export function retryDelay(attempt, random = Math.random) {
  const cap = Math.min(30000, 750 * 2 ** Math.max(0, Math.min(attempt, 6)));
  return cap / 2 * (1 + random());
}
