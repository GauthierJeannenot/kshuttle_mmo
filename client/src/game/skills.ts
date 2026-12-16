/**
 * Barre de compétences (contrat 2.11, comme Ragnarok 3) : les `AUTO_SKILL_SLOTS` compétences de la barre
 * d'auto-combat, la seule d'où l'on lance une compétence ; à côté, le bouton de soutien (liste de renforts).
 */
import { AUTO_SKILL_SLOTS, type SelfState, type SkillId, type SkillInfo, type SkillLevelInfo } from "../../../shared/protocol";

/** Touche du bouton de soutien, juste après la barre. */
export const SUPPORT_KEY = AUTO_SKILL_SLOTS + 1;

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

/** Compétences de la barre, dans son ordre : apprises, actives, `AUTO_SKILL_SLOTS` au plus. */
export function barSkills(skills: readonly SkillInfo[], me: SkillsOf & Pick<SelfState, "autoCombat">): SkillInfo[] {
  return listSkills(skills, me, me.autoCombat.config.skillOrder).slice(0, AUTO_SKILL_SLOTS);
}

/** Renforts de la liste de soutien, dans son ordre (apprises seulement). */
export function supportSkills(skills: readonly SkillInfo[], me: SkillsOf & Pick<SelfState, "autoCombat">): SkillInfo[] {
  return listSkills(skills, me, me.autoCombat.config.supportOrder ?? []);
}

function listSkills(skills: readonly SkillInfo[], me: SkillsOf, order: readonly SkillId[]): SkillInfo[] {
  const active = activeSkills(skills, me);
  return order.map((id) => active.find((s) => s.id === id)).filter((s): s is SkillInfo => !!s);
}

/** Bouton de soutien : renforts de la liste, et combien sont prêts. */
export interface SupportSlot {
  key: number;
  skills: SkillInfo[];
  ready: number;
}

export function supportSlot(
  skills: readonly SkillInfo[],
  me: SkillsOf & Pick<SelfState, "autoCombat" | "cooldownsUntil">,
  serverNow: number,
): SupportSlot {
  const list = supportSkills(skills, me);
  return { key: SUPPORT_KEY, skills: list, ready: list.filter((s) => cooldownRemaining(me.cooldownsUntil, s.id, serverNow) === 0).length };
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
