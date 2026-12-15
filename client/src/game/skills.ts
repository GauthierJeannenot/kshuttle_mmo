/**
 * Barre de compétences : quelles compétences, dans quel emplacement, verrouillées ou en recharge.
 */
import type { Role, SkillId, SkillInfo } from "../../../shared/protocol";
import { SKILL_BAR_SLOTS } from "../config";

export interface SkillSlot {
  /** Touche (1 à 6). */
  key: number;
  skill: SkillInfo;
  /** Niveau insuffisant (`unlockLevel`). */
  locked: boolean;
  /** Recharge restante en ms (0 = prête). */
  cooldownMs: number;
  /** Part de la recharge restante, de 1 (vient d'être utilisée) à 0 (prête). */
  cooldownFraction: number;
}

/**
 * Compétences du rôle actif, par niveau de déblocage puis dans l'ordre du serveur,
 * dans la limite des emplacements de la barre.
 */
export function barSkills(skills: readonly SkillInfo[], role: Role): SkillInfo[] {
  return skills
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.role === role)
    .sort((a, b) => a.s.unlockLevel - b.s.unlockLevel || a.i - b.i)
    .slice(0, SKILL_BAR_SLOTS)
    .map(({ s }) => s);
}

export function cooldownRemaining(cooldownsUntil: Record<SkillId, number>, skill: SkillId, serverNow: number): number {
  const until = cooldownsUntil[skill];
  return until === undefined ? 0 : Math.max(0, until - serverNow);
}

export function skillBar(
  skills: readonly SkillInfo[],
  role: Role,
  level: number,
  cooldownsUntil: Record<SkillId, number>,
  serverNow: number,
): SkillSlot[] {
  return barSkills(skills, role).map((skill, i) => {
    const cooldownMs = cooldownRemaining(cooldownsUntil, skill.id, serverNow);
    return {
      key: i + 1,
      skill,
      locked: level < skill.unlockLevel,
      cooldownMs,
      cooldownFraction: skill.cooldownMs > 0 ? Math.min(1, cooldownMs / skill.cooldownMs) : 0,
    };
  });
}

/** Texte court de recharge : « 3 » au-delà d'une seconde, « 0,4 » en dessous. */
export function formatCooldown(ms: number): string {
  if (ms <= 0) return "";
  if (ms >= 1000) return String(Math.ceil(ms / 1000));
  return (ms / 1000).toFixed(1).replace(".", ",");
}
