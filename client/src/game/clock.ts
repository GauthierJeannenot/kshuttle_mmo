/**
 * Estimation de l'horloge murale du serveur (`Date.now()` côté serveur), pour afficher les recharges
 * (`cooldownsUntil` est en temps serveur).
 *
 * Chaque `pong` donne un échantillon : serveur ≈ serverTime + aller-retour / 2 au moment de la réception.
 * Les instantanés (`serverTime`) donnent une borne basse quand aucun `pong` n'est encore arrivé.
 */
export class WallClock {
  /** Écart estimé : temps serveur − temps local. */
  private offset: number | null = null;
  private fromPong = false;

  onPong(clientTime: number, serverTime: number, localNow: number): void {
    const rtt = Math.max(0, localNow - clientTime);
    const sample = serverTime + rtt / 2 - localNow;
    if (this.offset === null || !this.fromPong) this.offset = sample;
    else this.offset = this.offset * 0.8 + sample * 0.2;
    this.fromPong = true;
  }

  /** Instantané reçu : utilisé seulement tant qu'aucun `pong` n'a répondu. */
  onSnapshot(serverTime: number, localNow: number): void {
    if (this.fromPong) return;
    const sample = serverTime - localNow;
    if (this.offset === null || sample > this.offset) this.offset = sample;
  }

  reset(): void {
    this.offset = null;
    this.fromPong = false;
  }

  /** Temps serveur estimé ; à défaut, l'heure locale (`Date.now()`). */
  serverNow(localNow: number): number {
    return this.offset === null ? Date.now() : localNow + this.offset;
  }

  get synced(): boolean {
    return this.offset !== null;
  }
}
