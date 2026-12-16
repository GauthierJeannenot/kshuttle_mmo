/**
 * Paliers de chasse, sans rendu : longueur du cycle en cours, prochain palier, textes.
 * Les formules sont celles du contrat (`HuntInfo`).
 */
import type { HuntInfo, HuntProgress, HuntReward } from "../../../shared/protocol";

/** Longueur du cycle numéro `cycles` (0 = premier), en victoires. */
export function cycleLength(info: HuntInfo, cycles: number): number {
  return Math.round(info.cycle * info.cycleGrowth ** cycles);
}

/** Victoires requises pour chaque palier du cycle en cours. */
export function tierKills(info: HuntInfo, cycles: number): number[] {
  const len = cycleLength(info, cycles);
  return info.tiers.map((t) => Math.round(len * t.at));
}

export interface HuntView {
  kills: number;
  cycles: number;
  cycleLength: number;
  /** Seuils des paliers du cycle en cours. */
  thresholds: number[];
  /** Prochain palier : victoires requises et récompense ; null si le contenu n'en a pas. */
  next: { kills: number; reward: HuntReward } | null;
}

export function huntView(info: HuntInfo, progress: HuntProgress | undefined): HuntView {
  const kills = progress?.kills ?? 0;
  const cycles = progress?.cycles ?? 0;
  const thresholds = tierKills(info, cycles);
  const i = thresholds.findIndex((k) => k > kills);
  const tier = i >= 0 ? info.tiers[i] : undefined;
  return {
    kills,
    cycles,
    cycleLength: cycleLength(info, cycles),
    thresholds,
    next: tier ? { kills: thresholds[i]!, reward: tier.reward } : null,
  };
}

/** « Alliage », « 70 ◉ », « 4 ✦ ». */
export function rewardText(r: HuntReward): string {
  switch (r.kind) {
    case "item":
      return r.quantity > 1 ? `${r.name} ×${r.quantity}` : r.name;
    case "currency":
      return `${r.amount} ◉`;
    case "huntCurrency":
      return `${r.amount} ✦`;
  }
}
