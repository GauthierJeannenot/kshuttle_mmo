/**
 * Barre de compétences : compétences actives apprises par la classe active (contrat 2.10), dans quel
 * emplacement, en recharge ou non. L'ordre d'auto-combat passe en premier, puis les autres compétences apprises.
 */
import type { SelfState, SkillId, SkillInfo, SkillLevelInfo } from "../../../shared/protocol";
import { SKILL_BAR_SLOTS } from "../config";

export interface SkillSlot {
  /** Touche (1 à 9). */
  key: number;
  skill: SkillInfo;
  /** Niveau appris. */
  level: number;
  /** Plus utilisable (compétence oubliée) : toujours faux pour une barre calculée à jour. */
  locked: boolean;
  /** Recharge restante en ms (0 = prête). */
  cooldownMs: number;
  /** Part de la recharge restante, de 1 (vient d'être utilisée) à 0 (prête). */
  cooldownFraction: number;
}

type SkillsOf = Pick<SelfState, "skills">;

/** Niveau appris d'une compétence par la classe active (0 = non apprise ; l'attaque normale compte 1). */
export function learnedLevel(me: SkillsOf, skill: SkillInfo | SkillId, skills?: readonly SkillInfo[]): number {
  const id = typeof skill === "string" ? skill : skill.id;
  const info = typeof skill === "string" ? skills?.find((s) => s.id === id) : skill;
  if (info?.basic) return 1;
  return me.skills.base.levels[id] ?? me.skills.evolution?.levels[id] ?? 0;
}

/** Données du niveau appris (le niveau 1 si la compétence n'est pas apprise). */
export function levelInfo(skill: SkillInfo, level: number): SkillLevelInfo {
  return skill.levels[Math.min(skill.levels.length, Math.max(1, level)) - 1]!;
}

/** Compétences actives apprises (ni passives, ni l'attaque normale), dans l'ordre du serveur. */
export function activeSkills(skills: readonly SkillInfo[], me: SkillsOf): SkillInfo[] {
  return skills.filter((s) => !s.basic && s.target !== "passive" && learnedLevel(me, s) > 0);
}

/**
 * Compétences de la barre : celles de l'ordre d'auto-combat d'abord, puis les autres compétences actives
 * apprises, dans la limite des emplacements.
 */
export function barSkills(skills: readonly SkillInfo[], me: SkillsOf & Pick<SelfState, "autoCombat">): SkillInfo[] {
  const active = activeSkills(skills, me);
  const order = me.autoCombat.config.skillOrder;
  const first = order.map((id) => active.find((s) => s.id === id)).filter((s): s is SkillInfo => !!s);
  const rest = active.filter((s) => !first.includes(s));
  return [...first, ...rest].slice(0, SKILL_BAR_SLOTS);
}

export function cooldownRemaining(cooldownsUntil: Record<SkillId, number>, skill: SkillId, serverNow: number): number {
  const until = cooldownsUntil[skill];
  return until === undefined ? 0 : Math.max(0, until - serverNow);
}

export function skillBar(
  skills: readonly SkillInfo[],
  me: SkillsOf & Pick<SelfState, "autoCombat" | "cooldownsUntil" | "globalCooldownUntil">,
  serverNow: number,
): SkillSlot[] {
  // Délai après lancer (`globalCooldownUntil`) : affiché s'il dépasse la recharge de la compétence.
  const global = Math.max(0, me.globalCooldownUntil - serverNow);
  return barSkills(skills, me).map((skill, i) => {
    const level = learnedLevel(me, skill);
    const info = levelInfo(skill, level);
    const own = cooldownRemaining(me.cooldownsUntil, skill.id, serverNow);
    const cooldownMs = Math.max(own, global);
    const total = own >= global ? info.cooldownMs : Math.max(global, info.afterCastMs);
    return {
      key: i + 1,
      skill,
      level,
      locked: false,
      cooldownMs,
      cooldownFraction: total > 0 ? Math.min(1, cooldownMs / total) : 0,
    };
  });
}

/** Texte court de recharge : « 3 » au-delà d'une seconde, « 0,4 » en dessous. */
export function formatCooldown(ms: number): string {
  if (ms <= 0) return "";
  if (ms >= 1000) return String(Math.ceil(ms / 1000));
  return (ms / 1000).toFixed(1).replace(".", ",");
}
