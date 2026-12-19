/**
 * Compteurs journaliers d'un personnage (contrat 2.24) : heure de bonus et premier coup de boss.
 *
 * Le jour change à `BONUS_HOUR.resetHour` h, heure de Paris (choix de Gauthier, 19/12/2026 : 3 h du matin, pas
 * minuit). Le temps de bonus non consommé est perdu ; il ne se consomme que lorsque le bonus est allumé et le joueur
 * connecté (voir `World`).
 */

import { BONUS_HOUR, type MonsterTypeId } from "../../shared/protocol.ts";
import { nextQuestReset, questDay } from "./quests.ts";

export interface StoredDaily {
  /** Jour (`AAAA-MM-JJ`, décalé de `BONUS_HOUR.resetHour` h) auquel se rapportent les compteurs. */
  day: string;
  /** Temps de bonus restant ce jour, en ms. */
  bonusMs: number;
  /** Bonus allumé (il ne se consomme qu'en jeu, connecté). */
  bonusActive: boolean;
  /** Boss dont le joueur a déjà eu la récompense de premier coup ce jour. */
  firstHits: MonsterTypeId[];
}

const SHIFT_MS = BONUS_HOUR.resetHour * 3_600_000;

/** Jour des compteurs journaliers à l'instant `ms`. */
export function dailyDay(ms: number): string {
  return questDay(ms - SHIFT_MS);
}

/** Prochaine remise à zéro des compteurs journaliers (`BONUS_HOUR.resetHour` h à Paris), en ms Unix. */
export function nextDailyReset(ms: number): number {
  return nextQuestReset(ms - SHIFT_MS) + SHIFT_MS;
}

export function freshDaily(ms: number): StoredDaily {
  return { day: dailyDay(ms), bonusMs: BONUS_HOUR.durationMs, bonusActive: false, firstHits: [] };
}

/** Relit les compteurs sauvegardés (colonne `daily`, migration 14) ; absent ou invalide = jour vide. */
export function parseDaily(raw: unknown): StoredDaily {
  const d = (raw && typeof raw === "object" ? raw : {}) as Partial<StoredDaily>;
  return {
    day: typeof d.day === "string" ? d.day : "",
    bonusMs: typeof d.bonusMs === "number" && Number.isFinite(d.bonusMs) ? Math.max(0, Math.min(BONUS_HOUR.durationMs, d.bonusMs)) : BONUS_HOUR.durationMs,
    bonusActive: d.bonusActive === true,
    firstHits: Array.isArray(d.firstHits) ? d.firstHits.filter((t): t is string => typeof t === "string") : [],
  };
}

/** Remet les compteurs à zéro si le jour a changé. Vrai si quelque chose a changé. */
export function ensureDaily(data: { daily: StoredDaily }, ms: number): boolean {
  const day = dailyDay(ms);
  if (data.daily.day === day) return false;
  data.daily = freshDaily(ms);
  return true;
}
