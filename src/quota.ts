export type Feature = 'moderation' | 'ask' | 'commentary' | 'summary';
type Limits = { rpm:number; rpd:number; commentaryRpm:number; summaryRpd?:number; commentaryRpd:number };
const minute = 60_000;
const day = 1440 * minute;

function limit(key:string, fallback:number):number {
  const raw = process.env[key]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0 || n > 1_000_000) {
    throw new Error(key+' must be an integer between 0 and 1000000');
  }
  return n;
}

// A single service process shares one budget. Only provider attempts consume it.
export class GeminiBudget {
  private history: {at:number; feature:Feature}[] = [];
  private pausedUntil = 0;
  private lastBackground = -Infinity;

  constructor(private readonly limits:Limits, private readonly now:()=>number = Date.now) {}

  backoff(retryMs:number) {
    this.pausedUntil = Math.max(this.pausedUntil, this.now()+retryMs);
  }

  take(feature:Feature):boolean {
    const now = this.now();
    if (now < this.pausedUntil) return false;
    const {rpm,rpd,commentaryRpm,commentaryRpd} = this.limits;
    const background = feature === 'commentary' || feature === 'summary';
    if (feature === 'commentary' && (!commentaryRpm || !commentaryRpd ||
      now-this.lastBackground < minute/commentaryRpm)) return false;
    while (this.history.length && this.history[0].at <= now-day) this.history.shift();
    if (this.history.length >= rpd - Number(background)) return false;
    let recent = 0, backgroundToday = 0, backgroundRecent = 0;
    for (const entry of this.history) {
      if (entry.feature === feature) backgroundToday++;
      if (entry.at > now-minute) {
        recent++;
        if (entry.feature === feature) backgroundRecent++;
      }
    }
    if (recent >= rpm - Number(background)) return false;
    if (feature === 'summary' && (backgroundRecent || backgroundToday >= (this.limits.summaryRpd ?? 30))) return false;
    if (feature === 'commentary') {
      if (backgroundToday >= commentaryRpd || backgroundRecent >= commentaryRpm) return false;
      this.lastBackground = now;
    }
    this.history.push({at:now,feature});
    return true;
  }
}

let budget: GeminiBudget | undefined;
export function sharedBudget() {
  // Read configuration lazily, after dotenv has loaded.
  return budget ??= new GeminiBudget({
    rpm:limit('GEMINI_RPM',10), rpd:limit('GEMINI_RPD',200),
    summaryRpd:limit('GEMINI_SUMMARY_RPD',30),
    commentaryRpm:limit('GEMINI_COMMENTARY_RPM',2), commentaryRpd:limit('GEMINI_COMMENTARY_RPD',50)
  }, () => Date.now());
}

export function retryDelay(header:string|null, body:unknown, failures:number, now=Date.now()) {
  const fallback = Math.min(900_000, 60_000 * 2**Math.min(failures-1,4));
  let delay = 0;
  if (header) {
    const ms = /^\d+(\.\d+)?$/.test(header) ? Number(header)*1000 : Date.parse(header)-now;
    if (Number.isFinite(ms)) delay = Math.max(delay,ms);
  }
  const details = (body as {error?:{details?:unknown}})?.error?.details;
  if (Array.isArray(details)) for (const info of details) {
    const match = /^(\d+(?:\.\d+)?)s$/.exec(String(info?.retryDelay));
    if (match && Number.isFinite(Number(match[1])*1000)) delay = Math.max(delay,Math.ceil(Number(match[1])*1000));
  }
  // Let a short provider-specified delay recover promptly on the first failure.
  return delay > 0 ? Math.max(delay, failures > 1 ? fallback : 1000) : fallback;
}
