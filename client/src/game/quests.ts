/** Quêtes journalières : vue des quêtes du joueur (logique pure, testable). */
import type { DailyQuest, EntityState, MonsterTypeId, MonsterTypeInfo, SelfState } from "../../../shared/protocol";
import { MONSTER_LEVELS, MONSTER_NAMES } from "./labels";

export type QuestStatus = "running" | "done" | "claimed";

export interface QuestView {
  id: string;
  monster: string;
  kills: number;
  target: number;
  status: QuestStatus;
  reward: string;
}

export function questStatus(q: DailyQuest): QuestStatus {
  if (q.claimed) return "claimed";
  return q.kills >= q.target ? "done" : "running";
}

/** Nom du monstre : type de la zone courante, puis table connue, puis identifiant. */
export function questMonsterName(type: MonsterTypeId, zoneTypes?: ReadonlyMap<MonsterTypeId, MonsterTypeInfo>): string {
  return zoneTypes?.get(type)?.name ?? MONSTER_NAMES[type] ?? type;
}

export function questRewardText(q: DailyQuest): string {
  const r = q.reward;
  return `${r.currency} ◉ · ${r.xp} XP · ${r.item.name} ×${r.item.quantity}`;
}

export function questViews(quests: readonly DailyQuest[], zoneTypes?: ReadonlyMap<MonsterTypeId, MonsterTypeInfo>): QuestView[] {
  return quests.map((q) => ({
    id: q.id,
    monster: questMonsterName(q.monsterType, zoneTypes),
    kills: Math.min(q.kills, q.target),
    target: q.target,
    status: questStatus(q),
    reward: questRewardText(q),
  }));
}

export interface QuestTracker {
  /** Quête suivie : la plus faible pas encore rendue (même ordre que l'automatisation du serveur). */
  text: string;
  kills: number;
  target: number;
  done: boolean;
  /** Automatisation en marche ; sinon un clic sur l'encart la relance. */
  auto: boolean;
  /** L'automatisation est assise à reprendre ses PV (elle repart à tous les PV) ; `null` sinon. */
  resting: { hp: number; maxHp: number } | null;
}

/**
 * Ajoute à l'encart l'état de repos : automatisation en marche et personnage assis. Sans cela,
 * une longue pause de régénération ressemble à une automatisation arrêtée.
 */
export function withQuestRest(view: QuestTracker | null, self: Pick<EntityState, "hp" | "maxHp" | "sitting"> | undefined): QuestTracker | null {
  if (!view) return null;
  const resting = view.auto && self?.sitting ? { hp: Math.round(self.hp), maxHp: self.maxHp } : null;
  return { ...view, resting };
}

/**
 * Encart « quête en cours » : affiché une fois les quêtes prises et tant qu'il en reste à rendre.
 * `levels` donne le niveau des monstres pour l'ordre (inconnu : ordre du serveur).
 */
export function questTracker(
  me: Pick<SelfState, "quests" | "questsTaken" | "questAuto"> | null,
  zoneTypes?: ReadonlyMap<MonsterTypeId, MonsterTypeInfo>,
  levels: Readonly<Record<string, number>> = MONSTER_LEVELS,
): QuestTracker | null {
  if (!me?.questsTaken) return null;
  const open = (me.quests ?? [])
    .map((q, i) => ({ q, i }))
    .filter(({ q }) => !q.claimed)
    .sort((a, b) => (levels[a.q.monsterType] ?? 0) - (levels[b.q.monsterType] ?? 0) || a.i - b.i);
  const first = open[0]?.q;
  if (!first) return null;
  const done = first.kills >= first.target;
  const name = questMonsterName(first.monsterType, zoneTypes);
  return {
    text: done ? `Rendre la quête : ${name}` : `Vaincre ${first.target} × ${name}`,
    kills: Math.min(first.kills, first.target),
    target: first.target,
    done,
    auto: me.questAuto ?? false,
    resting: null,
  };
}

/** Nombre de quêtes terminées et pas encore rendues. */
export function questsToClaim(quests: readonly DailyQuest[] | undefined): number {
  return (quests ?? []).filter((q) => questStatus(q) === "done").length;
}

/** Temps restant avant la remise à zéro, en texte court (« 5 h 12 min », « 12 min »). */
export function resetText(resetAt: number, serverNow: number | null): string {
  if (serverNow === null || resetAt <= 0) return "";
  const min = Math.max(0, Math.ceil((resetAt - serverNow) / 60_000));
  const h = Math.floor(min / 60);
  return h > 0 ? `${h} h ${String(min % 60).padStart(2, "0")} min` : `${min} min`;
}
