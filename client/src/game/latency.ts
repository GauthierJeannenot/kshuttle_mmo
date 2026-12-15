/** Mesure de latence à partir des `pong`. */
export class LatencyTracker {
  /** Dernier aller-retour mesuré, en ms. */
  lastRtt: number | null = null;
  /** Aller-retour lissé, en ms. */
  smoothedRtt: number | null = null;

  onPong(clientTime: number, now: number): number {
    const rtt = Math.max(0, now - clientTime);
    this.lastRtt = rtt;
    this.smoothedRtt = this.smoothedRtt === null ? rtt : this.smoothedRtt * 0.8 + rtt * 0.2;
    return rtt;
  }

  reset(): void {
    this.lastRtt = null;
    this.smoothedRtt = null;
  }
}
