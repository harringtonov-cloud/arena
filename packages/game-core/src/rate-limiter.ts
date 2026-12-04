/** Ограничитель частоты (token bucket): защита сервера от спама командами. */
export class RateLimiter {
  private tokens: number;
  private last: number;

  constructor(private readonly perSecond: number, private readonly burst = perSecond, now = 0) {
    this.tokens = burst;
    this.last = now;
  }

  /** true — команду можно принять. */
  allow(now: number): boolean {
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.perSecond);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
