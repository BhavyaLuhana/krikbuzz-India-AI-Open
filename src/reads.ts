import type { Pool } from 'pg';
import { snapshot, type Ball } from './engine.js';
import { affectsLeaderboard, leaderboard } from './predictions.js';

const ttlMs = 5000;

class CachedRead<T> {
  private current?: Promise<T>;
  private expiresAt = 0;

  constructor(private readonly load: () => Promise<T>) {}

  read(): Promise<T> {
    if (this.current && Date.now() < this.expiresAt) return this.current;

    this.expiresAt = Infinity;
    const pending = this.load().then(value => {
      // A commit during the query makes its result stale even for existing callers.
      if (this.current !== pending) return this.read();
      this.expiresAt = Date.now() + ttlMs;
      return value;
    }, error => {
      if (this.current === pending) this.invalidate();
      throw error;
    });
    this.current = pending;
    return pending;
  }

  invalidate(): void {
    this.current = undefined;
  }
}

export class MatchReads {
  private readonly snapshots: CachedRead<Awaited<ReturnType<typeof snapshot>>>;
  private readonly rankings: CachedRead<Awaited<ReturnType<typeof leaderboard>>>;
  private innings?: number;

  constructor(pool: Pool) {
    this.snapshots = new CachedRead(() => snapshot(pool));
    this.rankings = new CachedRead(() => leaderboard(pool));
  }

  snapshot() {
    return this.snapshots.read();
  }

  leaderboard() {
    return this.rankings.read();
  }

  invalidateBall(ball: Ball): void {
    this.snapshots.invalidate();
    // The first observed ball can itself start a new innings.
    if (ball.innings !== this.innings || affectsLeaderboard(ball)) {
      this.rankings.invalidate();
    }
    this.innings = ball.innings;
  }

  invalidateCommentary(): void {
    this.snapshots.invalidate();
  }
}
