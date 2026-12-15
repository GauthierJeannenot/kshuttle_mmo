/**
 * Interpolation des autres entités entre deux instantanés.
 *
 * Les instantanés sont rangés sur l'axe du temps serveur (tick × durée d'un tick).
 * On affiche le monde avec un retard fixe (INTERPOLATION_DELAY_MS) pour toujours
 * disposer de deux instantanés encadrants.
 */
import type { EntityId, EntityState } from "../../../shared/protocol";
import { TICK_MS } from "../config";

export interface TimedSnapshot {
  /** Temps serveur en ms (tick × TICK_MS). */
  time: number;
  entities: Map<EntityId, EntityState>;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Interpolation d'angle par le plus court chemin. */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

export function interpolateEntity(a: EntityState, b: EntityState, t: number): EntityState {
  return {
    ...b,
    pos: { x: lerp(a.pos.x, b.pos.x, t), y: lerp(a.pos.y, b.pos.y, t) },
    facing: lerpAngle(a.facing, b.facing, t),
  };
}

export class SnapshotBuffer {
  private readonly snapshots: TimedSnapshot[] = [];

  constructor(private readonly capacity = 32) {}

  get size(): number {
    return this.snapshots.length;
  }

  get latest(): TimedSnapshot | undefined {
    return this.snapshots[this.snapshots.length - 1];
  }

  clear(): void {
    this.snapshots.length = 0;
  }

  /** Ajoute un instantané ; ignore ceux qui arrivent en retard ou en double. */
  push(tick: number, entities: EntityState[]): void {
    const time = tick * TICK_MS;
    const last = this.latest;
    if (last && time <= last.time) return;
    this.snapshots.push({ time, entities: new Map(entities.map((e) => [e.id, e])) });
    while (this.snapshots.length > this.capacity) this.snapshots.shift();
  }

  /**
   * État interpolé au temps serveur `time`.
   * Une entité absente de l'instantané suivant a disparu ; une entité nouvelle apparaît telle quelle.
   * Pas d'extrapolation au-delà du dernier instantané.
   */
  sample(time: number): Map<EntityId, EntityState> {
    const snaps = this.snapshots;
    if (snaps.length === 0) return new Map();
    if (time <= snaps[0]!.time) return new Map(snaps[0]!.entities);
    const last = snaps[snaps.length - 1]!;
    if (time >= last.time) return new Map(last.entities);

    let i = snaps.length - 2;
    while (i > 0 && snaps[i]!.time > time) i--;
    const a = snaps[i]!;
    const b = snaps[i + 1]!;
    const t = (time - a.time) / (b.time - a.time);
    const out = new Map<EntityId, EntityState>();
    for (const [id, eb] of b.entities) {
      const ea = a.entities.get(id);
      out.set(id, ea ? interpolateEntity(ea, eb, t) : eb);
    }
    return out;
  }
}

/**
 * Estime l'écart entre horloge locale et horloge serveur à partir des instantanés reçus.
 * On garde l'écart le plus favorable (instantané arrivé le plus vite), qui remonte doucement
 * pour suivre une éventuelle dérive.
 */
export class ServerClock {
  private offset: number | null = null;

  /** `serverTime` = tick × TICK_MS, `localNow` = horloge locale (ms). */
  observe(serverTime: number, localNow: number): void {
    const sample = localNow - serverTime;
    if (this.offset === null || sample < this.offset || Math.abs(sample - this.offset) > 1000) {
      this.offset = sample;
    } else {
      // Dérive lente vers les échantillons récents (≈ 1 ms par instantané au plus).
      this.offset += Math.min(1, sample - this.offset);
    }
  }

  reset(): void {
    this.offset = null;
  }

  /** Temps serveur estimé correspondant à `localNow`, ou null tant qu'aucun instantané n'est reçu. */
  serverNow(localNow: number): number | null {
    return this.offset === null ? null : localNow - this.offset;
  }
}
