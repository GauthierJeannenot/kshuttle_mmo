/**
 * Progression : courbe d'XP, statistiques par rôle et par niveau, points d'attributs.
 *
 * Réglage visé : niveau 10 en 20 à 30 minutes de jeu en auto-combat, en changeant de
 * cible quand le niveau monte (vérifié par `test/balance.test.ts`).
 */

import type { Build, Role, StatName } from "../../../shared/protocol.ts";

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

interface BuildGrowth {
  /** Statistiques au niveau 1, sans point ni équipement. */
  base: Record<StatName, number>;
  /** Gain par niveau au-delà du premier. */
  perLevel: Record<StatName, number>;
}

/**
 * Statistiques des builds : proches de celles de leur rôle, décalées vers la statistique du build.
 * Le gardien a plus de PV et de défense, l'attaquant plus de dégâts, le soutien soigne et renforce.
 * - `attack` : dégâts des compétences physiques ;
 * - `power` : dégâts des compétences de seiðr (magie) ;
 * - `heal` : puissance des soins, et dégâts sacrés de la Valkyrie ;
 * - `defense` : réduit les dégâts reçus (voir `mitigate` dans `world.ts`).
 */
export const BUILD_GROWTH: Record<Build, BuildGrowth> = {
  // Rempart : encore plus de défense et de PV, moins d'attaque.
  bulwark: {
    base: { maxHp: 160, attack: 10, defense: 9, power: 4, heal: 5 },
    perLevel: { maxHp: 19, attack: 1.4, defense: 1.7, power: 0.7, heal: 0.9 },
  },
  // Fils du tonnerre : un peu moins résistant, plus de puissance pour la foudre.
  thunder: {
    base: { maxHp: 150, attack: 11, defense: 7, power: 6, heal: 4 },
    perLevel: { maxHp: 18, attack: 1.6, defense: 1.4, power: 1.2, heal: 0.7 },
  },
  // Chasseur d'Ullr : attaque physique.
  hunter: {
    base: { maxHp: 110, attack: 13, defense: 5, power: 6, heal: 3 },
    perLevel: { maxHp: 14, attack: 2, defense: 1.1, power: 1.1, heal: 0.5 },
  },
  // Runiste : puissance magique.
  runecaster: {
    base: { maxHp: 115, attack: 7, defense: 5, power: 13, heal: 3 },
    perLevel: { maxHp: 15, attack: 1.1, defense: 1.3, power: 2.2, heal: 0.5 },
  },
  // Völva : soin.
  volva: {
    base: { maxHp: 115, attack: 7, defense: 5, power: 10, heal: 13 },
    perLevel: { maxHp: 13, attack: 1, defense: 1, power: 1.8, heal: 2.4 },
  },
  // Valkyrie : mêlée, plus de PV, d'attaque et de défense, soin qui nourrit ses frappes sacrées.
  valkyrie: {
    base: { maxHp: 130, attack: 11, defense: 7, power: 5, heal: 10 },
    perLevel: { maxHp: 15, attack: 1.6, defense: 1.3, power: 0.8, heal: 1.8 },
  },
};

/** Statistiques d'un build à un niveau, sans points ni équipement, arrondies. */
export function buildStats(build: Build, level: number): Record<StatName, number> {
  const g = BUILD_GROWTH[build];
  const out = {} as Record<StatName, number>;
  for (const s of STAT_NAMES) out[s] = Math.round(g.base[s] + g.perLevel[s] * (level - 1));
  return out;
}

/** Les deux builds de chaque rôle ; le premier est celui par défaut. */
export const ROLE_BUILDS: Record<Role, readonly [Build, Build]> = {
  guardian: ["bulwark", "thunder"],
  striker: ["hunter", "runecaster"],
  support: ["volva", "valkyrie"],
};

export const BUILDS: readonly Build[] = ["bulwark", "thunder", "hunter", "runecaster", "volva", "valkyrie"];

/** Build des nouveaux personnages. */
export const DEFAULT_BUILD: Build = "hunter";
