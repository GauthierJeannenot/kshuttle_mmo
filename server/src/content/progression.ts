/**
 * Progression : courbe d'XP de Ragnarok pre-renewal (table de base, taux x1), builds.
 *
 * Les attributs, leurs points et les stats dérivées sont dans `combat/stats.ts`.
 */

import { MAX_LEVEL, type Build, type Role } from "../../../shared/protocol.ts";

export { MAX_LEVEL };

/**
 * XP pour passer du niveau `i + 1` au suivant (table de base pre-renewal de Ragnarok, taux x1).
 * 98 entrées : du niveau 1 au niveau 98.
 */
const BASE_EXP: readonly number[] = [
  9, 16, 25, 36, 77, 112, 153, 200,
  253, 320, 385, 490, 585, 700, 830, 970,
  1_120, 1_260, 1_420, 1_620, 1_860, 1_990, 2_240, 2_504,
  2_950, 3_426, 3_934, 4_474, 6_889, 7_995, 9_174, 10_425,
  11_748, 13_967, 15_775, 17_678, 19_677, 21_773, 30_543, 34_212,
  38_065, 42_102, 46_323, 53_026, 58_419, 64_041, 69_892, 75_973,
  102_468, 115_254, 128_692, 142_784, 157_528, 178_184, 196_300, 215_198,
  234_879, 255_341, 330_188, 365_914, 403_224, 442_116, 482_590, 536_948,
  585_191, 635_278, 687_211, 740_988, 925_400, 1_473_746, 1_594_058, 1_718_928,
  1_848_355, 1_982_340, 2_230_113, 2_386_162, 2_547_417, 2_713_878, 3_206_160, 3_681_024,
  4_022_472, 4_377_024, 4_744_680, 5_125_440, 5_767_272, 6_204_000, 6_655_464, 7_121_664,
  7_602_600, 9_738_720, 11_649_960, 13_643_520, 18_339_300, 23_836_800, 35_658_000, 48_687_000,
  58_135_000, 99_999_998,
];

/** XP nécessaire pour passer du niveau `level` au suivant (0 au niveau maximum). */
export function xpToNext(level: number): number {
  if (level >= MAX_LEVEL || level < 1) return 0;
  return BASE_EXP[level - 1]!;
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

/** Les deux builds de chaque rôle ; le premier est celui par défaut. */
export const ROLE_BUILDS: Record<Role, readonly [Build, Build]> = {
  guardian: ["bulwark", "thunder"],
  striker: ["hunter", "runecaster"],
  support: ["volva", "valkyrie"],
};

export const BUILDS: readonly Build[] = ["bulwark", "thunder", "hunter", "runecaster", "volva", "valkyrie"];

/** Build des nouveaux personnages. */
export const DEFAULT_BUILD: Build = "hunter";
