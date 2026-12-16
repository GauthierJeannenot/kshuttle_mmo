/**
 * Barre de compétences : quelles compétences, dans quel emplacement, verrouillées ou en recharge.
 */
import { BUILD_ROLE, GLOBAL_COOLDOWN_MS, type Build, type SkillId, type SkillInfo } from "../../../shared/protocol";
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

/** Vrai si la compétence sert au build : la sienne ou le tronc commun (`build: null`) de son rôle. */
export function usableBy(skill: SkillInfo, build: Build): boolean {
  return skill.build === null ? skill.role === BUILD_ROLE[build] : skill.build === build;
}

/**
 * Compétences du build actif (et du tronc commun de son rôle), par niveau de déblocage puis
 * dans l'ordre du serveur, dans la limite des emplacements de la barre.
 */
export function barSkills(skills: readonly SkillInfo[], build: Build): SkillInfo[] {
  return skills
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => usableBy(s, build))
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
  build: Build,
  level: number,
  cooldownsUntil: Record<SkillId, number>,
  serverNow: number,
  /** Fin de la recharge globale (`SelfState.globalCooldownUntil`), temps serveur. */
  globalCooldownUntil = 0,
): SkillSlot[] {
  const global = Math.max(0, globalCooldownUntil - serverNow);
  return barSkills(skills, build).map((skill, i) => {
    const own = cooldownRemaining(cooldownsUntil, skill.id, serverNow);
    // La recharge globale ne s'affiche que si elle dépasse celle de la compétence.
    const cooldownMs = Math.max(own, global);
    return {
      key: i + 1,
      skill,
      locked: level < skill.unlockLevel,
      cooldownMs,
      cooldownFraction: own >= global ? (skill.cooldownMs > 0 ? Math.min(1, own / skill.cooldownMs) : 0) : Math.min(1, global / GLOBAL_COOLDOWN_MS),
    };
  });
}

/** Texte court de recharge : « 3 » au-delà d'une seconde, « 0,4 » en dessous. */
export function formatCooldown(ms: number): string {
  if (ms <= 0) return "";
  if (ms >= 1000) return String(Math.ceil(ms / 1000));
  return (ms / 1000).toFixed(1).replace(".", ",");
}
