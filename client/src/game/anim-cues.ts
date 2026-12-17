/**
 * Indices d'animation tirés des évènements du serveur : dernière attaque lancée et dernier coup
 * reçu par entité. Le serveur reste seul juge : le client ne fait que rejouer ce qu'il annonce.
 */
import type { EntityId } from "../../../shared/protocol";

export interface AnimCue {
  /** Instant local (ms) de la dernière attaque ou compétence lancée, 0 = jamais. */
  attackAt: number;
  /** Instant local (ms) du dernier coup reçu, 0 = jamais. */
  hitAt: number;
}

export class AnimCues {
  private readonly cues = new Map<EntityId, AnimCue>();

  attack(id: EntityId, now: number): void {
    this.entry(id).attackAt = now;
  }

  hit(id: EntityId, now: number): void {
    this.entry(id).hitAt = now;
  }

  get(id: EntityId): AnimCue | undefined {
    return this.cues.get(id);
  }

  /** Changement de zone : les entités d'avant ne reviendront pas. */
  clear(): void {
    this.cues.clear();
  }

  private entry(id: EntityId): AnimCue {
    let c = this.cues.get(id);
    if (!c) this.cues.set(id, (c = { attackAt: 0, hitAt: 0 }));
    return c;
  }
}
