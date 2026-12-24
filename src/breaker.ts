// A late success from an earlier generation must never close a newer outage.
export class CircuitBreaker {
  private failures = 0;
  private active = 0;
  private retryAt = 0;
  private generation = 0;
  private probing = false;

  constructor(private readonly limit:number, private readonly cooldownMs:number,
    private readonly maxConcurrent:number) {}

  async run(task:()=>Promise<string|null>, admit:()=>boolean = () => true):Promise<string|null> {
    if (this.probing || Date.now() < this.retryAt || this.active >= this.maxConcurrent) return null;
    // Skipping a request for quota reasons is not a provider failure.
    if (!admit()) return null;
    const probe = this.retryAt !== 0;
    const generation = this.generation;
    this.probing = probe;
    this.active++;
    let value:string|null = null;
    try { value = await task(); }
    catch { value = null; }
    finally { this.active--; }
    if (generation !== this.generation) return value;
    this.probing = false;
    if (value !== null) {
      this.failures = 0;
      this.retryAt = 0;
    } else if (probe || ++this.failures >= this.limit) {
      this.generation++;
      this.retryAt = Date.now() + this.cooldownMs;
    }
    return value;
  }
}
