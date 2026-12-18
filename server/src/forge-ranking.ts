/**
 * Classement des forgerons (contrat 2.16, `FORGE_RANKING`), commun à toutes les zones.
 *
 * Choix de Gauthier (18/12/2026) : points selon le niveau des objets fabriqués avec le Forgeron pour classe active
 * (1, 3 ou 10) et 25 par raffinage +10 réussi ; les 10 premiers donnent de l'ATK aux armes qui portent leur nom.
 * Égalité de points : le premier arrivé à ce total passe devant.
 */

import { FORGE_RANKING } from "../../shared/protocol.ts";

export interface ForgeRankingEntry {
  name: string;
  points: number;
}

export class ForgeRanking {
  private readonly entries = new Map<string, { points: number; seq: number }>();
  private seq = 0;
  private ranked: ReadonlySet<string> = new Set();
  private readonly listeners = new Set<() => void>();

  /** Charge les points sauvegardés (déjà triés : meilleur d'abord, premier arrivé d'abord). */
  seed(list: readonly ForgeRankingEntry[]): void {
    for (const e of list) if (e.points > 0) this.entries.set(e.name, { points: e.points, seq: this.seq++ });
    this.recompute();
  }

  /** Points connus d'un forgeron (personnage chargé en jeu). */
  ensure(name: string, points: number): void {
    if (points > 0 && !this.entries.has(name)) {
      this.entries.set(name, { points, seq: this.seq++ });
      this.recompute();
    }
  }

  /** Points d'un forgeron mis à jour (`points` = nouveau total). */
  set(name: string, points: number): void {
    this.entries.set(name, { points, seq: this.seq++ });
    this.recompute();
  }

  /** Les `FORGE_RANKING.size` premiers. */
  top(): ForgeRankingEntry[] {
    return [...this.entries.entries()]
      .filter(([, e]) => e.points > 0)
      .sort(([, a], [, b]) => b.points - a.points || a.seq - b.seq)
      .slice(0, FORGE_RANKING.size)
      .map(([name, e]) => ({ name, points: e.points }));
  }

  /** Noms des forgerons classés (bonus d'ATK de leurs armes). */
  rankedNames(): ReadonlySet<string> {
    return this.ranked;
  }

  /** Appelé quand la liste des forgerons classés change (stats à recalculer). Rend de quoi se désabonner. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private recompute(): void {
    const next = new Set(this.top().map((e) => e.name));
    const same = next.size === this.ranked.size && [...next].every((n) => this.ranked.has(n));
    if (same) return;
    this.ranked = next;
    for (const l of this.listeners) l();
  }
}

/** Points d'un objet fabriqué : niveau d'arme, ou palier d'armure borné à 3. */
export function craftPoints(level: number): number {
  const i = Math.max(1, Math.min(FORGE_RANKING.craftPoints.length, level)) - 1;
  return FORGE_RANKING.craftPoints[i]!;
}
