/** Quêtes journalières : vue des quêtes du joueur (logique pure, testable). */
import type { DailyQuest, MonsterTypeId, MonsterTypeInfo } from "../../../shared/protocol";
import { MONSTER_NAMES } from "./labels";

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
