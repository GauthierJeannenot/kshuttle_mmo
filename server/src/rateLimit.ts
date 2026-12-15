/**
 * Seau à jetons : `ratePerSecond` jetons regagnés par seconde, au plus `capacity`.
 * Chaque message consomme un jeton ; sans jeton, le message est refusé.
 */
export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    private readonly ratePerSecond: number,
    private readonly capacity: number,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  private refill(): void {
    const t = this.now();
    const elapsed = Math.max(0, t - this.last) / 1000;
    this.last = t;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.ratePerSecond);
  }

  /** Tente de consommer un jeton. Renvoie false si le débit est dépassé. */
  take(): boolean {
    this.refill();
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  /** Délai avant qu'un jeton soit de nouveau disponible, en ms (0 s'il y en a un). */
  retryAfterMs(): number {
    this.refill();
    if (this.tokens >= 1) return 0;
    return Math.ceil(((1 - this.tokens) / this.ratePerSecond) * 1000);
  }
}
