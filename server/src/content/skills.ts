/**
 * Compétences : 4 par rôle, débloquées par niveau.
 *
 * Un seul niveau débloque les compétences des trois rôles ; le personnage n'utilise que
 * celles du rôle de son préréglage actif. Ajouter une compétence = ajouter une entrée ici.
 */

import type { Role, SkillId, SkillInfo, StatName } from "../../../shared/protocol.ts";

export type SkillEffect =
  /** Dégâts : `base + attack × attackRatio + power × powerRatio`, réduits par la défense. */
  | { kind: "damage"; base: number; attackRatio: number; powerRatio: number }
  /** Soin : `base + heal × healRatio`. */
  | { kind: "heal"; base: number; healRatio: number }
  /** Renfort temporaire d'une statistique : `base + heal × healRatio`, pendant `durationMs`. */
  | { kind: "buff"; stat: StatName; base: number; healRatio: number; durationMs: number };

export interface SkillDef extends SkillInfo {
  effect: SkillEffect;
}

export const SKILLS: SkillDef[] = [
  // --- Gardien : mêlée résistante -----------------------------------------
  {
    id: "shield_bash",
    name: "Coup de bouclier",
    role: "guardian",
    unlockLevel: 1,
    range: 1.6,
    cooldownMs: 1000,
    target: "enemy",
    effect: { kind: "damage", base: 9, attackRatio: 1.25, powerRatio: 0 },
  },
  {
    id: "oak_wall",
    name: "Rempart de chêne",
    role: "guardian",
    unlockLevel: 3,
    range: 0,
    cooldownMs: 20_000,
    target: "self",
    effect: { kind: "buff", stat: "defense", base: 6, healRatio: 0.3, durationMs: 10_000 },
  },
  {
    id: "thunder_hammer",
    name: "Marteau tonnant",
    role: "guardian",
    unlockLevel: 5,
    range: 1.6,
    cooldownMs: 6000,
    target: "enemy",
    effect: { kind: "damage", base: 18, attackRatio: 2.2, powerRatio: 0.4 },
  },
  {
    id: "ember_vow",
    name: "Serment de braise",
    role: "guardian",
    unlockLevel: 8,
    range: 0,
    cooldownMs: 25_000,
    target: "self",
    effect: { kind: "heal", base: 30, healRatio: 3 },
  },

  // --- Attaquant : distance ---------------------------------------------
  {
    id: "ash_arrow",
    name: "Flèche de frêne",
    role: "striker",
    unlockLevel: 1,
    range: 6,
    cooldownMs: 1000,
    target: "enemy",
    effect: { kind: "damage", base: 6, attackRatio: 1, powerRatio: 0 },
  },
  {
    id: "frost_volley",
    name: "Salve de givre",
    role: "striker",
    unlockLevel: 3,
    range: 6,
    cooldownMs: 5000,
    target: "enemy",
    effect: { kind: "damage", base: 10, attackRatio: 1.2, powerRatio: 0.8 },
  },
  {
    id: "raven_eye",
    name: "Œil du corbeau",
    role: "striker",
    unlockLevel: 5,
    range: 0,
    cooldownMs: 20_000,
    target: "self",
    effect: { kind: "buff", stat: "attack", base: 6, healRatio: 0.5, durationMs: 10_000 },
  },
  {
    id: "mist_piercer",
    name: "Trait perce-brume",
    role: "striker",
    unlockLevel: 8,
    range: 7,
    cooldownMs: 8000,
    target: "enemy",
    effect: { kind: "damage", base: 20, attackRatio: 2.2, powerRatio: 0.5 },
  },

  // --- Soutien : soins et renforts ---------------------------------------
  {
    id: "seidr_spark",
    name: "Étincelle de seiðr",
    role: "support",
    unlockLevel: 1,
    range: 5,
    cooldownMs: 1000,
    target: "enemy",
    effect: { kind: "damage", base: 5, attackRatio: 0, powerRatio: 1 },
  },
  {
    id: "eir_breath",
    name: "Souffle d'Eir",
    role: "support",
    unlockLevel: 3,
    range: 5,
    cooldownMs: 4000,
    target: "ally",
    effect: { kind: "heal", base: 12, healRatio: 1.5 },
  },
  {
    id: "warding_rune",
    name: "Rune de garde",
    role: "support",
    unlockLevel: 5,
    range: 5,
    cooldownMs: 15_000,
    target: "ally",
    effect: { kind: "buff", stat: "defense", base: 4, healRatio: 0.4, durationMs: 12_000 },
  },
  {
    id: "spirit_lantern",
    name: "Lanterne des esprits",
    role: "support",
    unlockLevel: 8,
    range: 5,
    cooldownMs: 7000,
    target: "enemy",
    effect: { kind: "damage", base: 16, attackRatio: 0, powerRatio: 2.2 },
  },
];

export const SKILLS_BY_ID: ReadonlyMap<SkillId, SkillDef> = new Map(SKILLS.map((s) => [s.id, s]));

/** Informations publiques des compétences (envoyées dans `welcome`). */
export function skillInfos(): SkillInfo[] {
  return SKILLS.map(({ effect: _effect, ...info }) => info);
}

/** Compétences d'un rôle, dans l'ordre par défaut de l'auto-combat (niveau de déblocage décroissant). */
export function defaultSkillOrder(role: Role): SkillId[] {
  return SKILLS.filter((s) => s.role === role)
    .sort((a, b) => b.unlockLevel - a.unlockLevel)
    .map((s) => s.id);
}
