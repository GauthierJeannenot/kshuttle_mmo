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

/** Définition sans description : la description est générée depuis l'effet. */
type SkillSource = Omit<SkillDef, "description">;

const SKILL_SOURCES: SkillSource[] = [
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

/** Statistique précédée de son article, et forme « de la statistique ». */
const STAT_THE: Record<StatName, string> = {
  maxHp: "les PV max",
  attack: "l'attaque",
  defense: "la défense",
  power: "la puissance",
  heal: "le soin",
};
const STAT_YOUR: Record<StatName, string> = {
  maxHp: "vos PV max",
  attack: "votre attaque",
  defense: "votre défense",
  power: "votre puissance",
  heal: "votre soin",
};
const STAT_YOURS: Record<StatName, string> = {
  maxHp: "les vôtres",
  attack: "la vôtre",
  defense: "la vôtre",
  power: "la vôtre",
  heal: "le vôtre",
};
const STAT_OF: Record<StatName, string> = {
  maxHp: "des PV max",
  attack: "de l'attaque",
  defense: "de la défense",
  power: "de la puissance",
  heal: "du soin",
};

/** Pourcentage lisible : 1.25 → « 125 % ». */
function pct(ratio: number): string {
  return `${Math.round(ratio * 100)} %`;
}

/** « base + x % de l'attaque + y % de la puissance », en omettant les termes nuls. */
function formula(base: number, terms: Array<[number, StatName]>): string {
  const parts = [String(base), ...terms.filter(([r]) => r > 0).map(([r, stat]) => `${pct(r)} ${STAT_OF[stat]}`)];
  return parts.join(" + ");
}

/** Texte d'aide d'une compétence, effets chiffrés compris (contrat 2.1, `SkillInfo.description`). */
export function describeSkill(s: SkillSource): string {
  const e = s.effect;
  switch (e.kind) {
    case "damage":
      return `Inflige ${formula(e.base, [[e.attackRatio, "attack"], [e.powerRatio, "power"]])} en dégâts, réduits par la défense de la cible.`;
    case "heal": {
      const amount = formula(e.base, [[e.healRatio, "heal"]]);
      return s.target === "self" ? `Vous rend ${amount} en PV.` : `Rend ${amount} en PV à un allié ou à vous-même.`;
    }
    case "buff": {
      const amount = formula(e.base, [[e.healRatio, "heal"]]);
      const who = s.target === "self" ? STAT_YOUR[e.stat] : `${STAT_THE[e.stat]} d'un allié ou ${STAT_YOURS[e.stat]}`;
      return `Augmente ${who} de ${amount} pendant ${e.durationMs / 1000} s.`;
    }
  }
}

export const SKILLS: SkillDef[] = SKILL_SOURCES.map((s) => ({ ...s, description: describeSkill(s) }));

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
