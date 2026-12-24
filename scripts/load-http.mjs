export async function getJson(base, path, timeoutMs = 10000) {
  const started = performance.now();
  const signal = AbortSignal.timeout(timeoutMs);
  const context = () => `GET ${path} (elapsed ${Math.round(performance.now() - started)} ms, budget ${timeoutMs} ms)`;
  let response;
  try {
    response = await fetch(new URL(path, base), { signal });
    if (response.ok) return await response.json();
  } catch (cause) {
    const reason = signal.aborted ? 'timed out' : cause.message;
    const error = new Error(`${context()}: ${reason}`, { cause });
    error.transient = signal.aborted || !!cause.cause?.code;
    throw error;
  }
  const error = new Error(`${context()}: HTTP ${response.status}`);
  await response.body?.cancel().catch(() => {});
  error.status = response.status;
  throw error;
}

export async function waitForReady(base, budgetMs = 90000, retryMs = 1000) {
  const started = performance.now();
  const remaining = () => Math.ceil(budgetMs - (performance.now() - started));
  let attempts = 0;
  let lastError;
  while (remaining() > 0) {
    attempts++;
    try {
      const health = await getJson(base, '/api/health', Math.max(1, remaining()));
      if (health?.status !== 'ok') throw Error('GET /api/health returned an unexpected health response');
      return { attempts, startupMs: Math.round(performance.now() - started) };
    } catch (error) {
      if (![502, 503, 504].includes(error.status) && !error.transient) throw error;
      lastError = error;
    }
    if (remaining() > 0) await new Promise(resolve => setTimeout(resolve, Math.min(retryMs, remaining())));
  }
  throw Error('GET /api/health timed out after ' + Math.round(performance.now() - started) +
    ' ms (startup limit ' + budgetMs + ' ms). Last failure: ' + lastError?.message);
}
