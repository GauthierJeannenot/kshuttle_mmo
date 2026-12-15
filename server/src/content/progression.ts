/**
 * Progression : courbe d'XP, statistiques par rôle et par niveau, points d'attributs.
 *
 * Réglage visé : niveau 10 en 20 à 30 minutes de jeu en auto-combat, en changeant de
 * cible quand le niveau monte (vérifié par `test/balance.test.ts`).
 */

import type { Role, StatName } from "../../../shared/protocol.ts";

/** Niveau maximum au lancement (document de pilotage : environ 30). */
export const MAX_LEVEL = 30;

/** Points d'attributs gagnés à chaque niveau. */
export const POINTS_PER_LEVEL = 3;

export const STAT_NAMES: readonly StatName[] = ["maxHp", "attack", "defense", "power", "heal"];

/** Gain d'une statistique par point d'attribut réparti. */
export const STAT_PER_POINT: Record<StatName, number> = {
  maxHp: 8,
  attack: 1,
  defense: 1,
  power: 1,
  heal: 1,
};

/** XP nécessaire pour passer du niveau `level` au suivant (0 au niveau maximum). */
export function xpToNext(level: number): number {
  if (level >= MAX_LEVEL) return 0;
  return Math.round(105 * Math.pow(level, 1.55));
}

/**
 * XP gagnée sur un monstre selon l'écart de niveau : pleine jusqu'à 2 niveaux sous le
 * joueur, puis réduite de 20 % par niveau d'écart, au moins 10 %. Un monstre plus fort
 * rapporte 10 % de plus par niveau d'écart, au plus +50 %.
 */
export function xpFactor(playerLevel: number, monsterLevel: number): number {
  const diff = playerLevel - monsterLevel;
  if (diff <= 0) return Math.min(1.5, 1 + 0.1 * -diff);
  if (diff <= 2) return 1;
  return Math.max(0.1, 1 - 0.2 * (diff - 2));
}

interface RoleGrowth {
  /** Statistiques au niveau 1, sans point ni équipement. */
  base: Record<StatName, number>;
  /** Gain par niveau au-delà du premier. */
  perLevel: Record<StatName, number>;
}

/**
 * Statistiques des rôles. Le gardien a plus de PV et de défense, l'attaquant plus de
 * dégâts, le soutien soigne et renforce.
 * - `attack` : dégâts des compétences physiques ;
 * - `power` : dégâts des compétences de seiðr (magie) ;
 * - `heal` : puissance des soins ;
 * - `defense` : réduit les dégâts reçus (voir `mitigate` dans `world.ts`).
 */
export const ROLE_GROWTH: Record<Role, RoleGrowth> = {
  guardian: {
    base: { maxHp: 150, attack: 11, defense: 8, power: 4, heal: 4 },
    perLevel: { maxHp: 18, attack: 1.6, defense: 1.5, power: 0.8, heal: 0.8 },
  },
  striker: {
    base: { maxHp: 105, attack: 12, defense: 4, power: 8, heal: 3 },
    perLevel: { maxHp: 12, attack: 1.9, defense: 0.8, power: 1.5, heal: 0.5 },
  },
  support: {
    base: { maxHp: 115, attack: 8, defense: 5, power: 11, heal: 12 },
    perLevel: { maxHp: 13, attack: 1.2, defense: 1, power: 2, heal: 2.2 },
  },
};

/** Statistiques d'un rôle à un niveau, sans points ni équipement, arrondies. */
export function roleStats(role: Role, level: number): Record<StatName, number> {
  const g = ROLE_GROWTH[role];
  const out = {} as Record<StatName, number>;
  for (const s of STAT_NAMES) out[s] = Math.round(g.base[s] + g.perLevel[s] * (level - 1));
  return out;
}

/** Rôle des nouveaux personnages, tant que le contrat ne permet pas d'en changer (voir NOTES-PROTOCOLE.md). */
export const DEFAULT_ROLE: Role = "striker";
