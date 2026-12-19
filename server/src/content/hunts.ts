/**
 * Paliers de chasse : par type de monstre, un compteur de victoires (seul le joueur qui a
 * attribué le monstre compte). Un cycle a quatre paliers, à 25, 50, 75 et 100 % de sa
 * longueur, dans l'ordre du document de pilotage : métal d'amélioration, monnaie courante,
 * monnaie de chasse, âme du monstre. Au dernier palier, un nouveau cycle commence, 25 % plus
 * long que le précédent (décision de Gauthier du 16/12/2026) ; les récompenses ne changent pas.
 *
 * Plus l'âme est rare, plus le cycle est long. C'est la source de monnaie courante tant
 * qu'il n'y a pas de quêtes journalières.
 */

import type { HuntInfo, HuntReward as HuntRewardInfo, ItemDefId, MonsterTypeId } from "../../../shared/protocol.ts";
import { ITEMS_BY_ID } from "./items.ts";
import { MONSTER_TYPES } from "./monsters.ts";

/** Métaux d'amélioration (sans usage tant que l'amélioration n'existe pas). */
export const ALLOY: ItemDefId = "alloy";
export const ARMOR_PLATE: ItemDefId = "armor_reinforcement";

export type HuntReward =
  | { kind: "item"; item: ItemDefId; quantity: number }
  | { kind: "currency"; amount: number }
  | { kind: "huntCurrency"; amount: number };

export interface HuntTier {
  /** Part du cycle (0 à 1] à atteindre pour ce palier. */
  at: number;
  reward: HuntReward;
}

export interface HuntDef {
  monsterType: MonsterTypeId;
  /** Longueur du premier cycle, en victoires. */
  cycle: number;
  tiers: HuntTier[];
}

/** Allongement de chaque nouveau cycle (+25 %). */
export const CYCLE_GROWTH = 1.25;

/** Longueur du cycle numéro `completed` (0 = premier cycle), en victoires. */
export function cycleLength(def: HuntDef, completed: number): number {
  return Math.round(def.cycle * Math.pow(CYCLE_GROWTH, completed));
}

/** Victoires requises pour chaque palier du cycle numéro `completed`. */
export function tierKills(def: HuntDef, completed: number): number[] {
  const len = cycleLength(def, completed);
  return def.tiers.map((t) => Math.round(len * t.at));
}

/** Longueur du cycle selon la rareté de l'âme du monstre. */
const CYCLE_BY_SOUL_RARITY: Record<string, number> = { rare: 150, epic: 250 };

/** Métal donné au premier palier : Alliage pour les monstres « armes », Renfort d'armure sinon. */
const METAL: Record<MonsterTypeId, ItemDefId> = {
  moss_wight: ARMOR_PLATE,
  root_grub: ARMOR_PLATE,
  mani_hare: ARMOR_PLATE,
  rime_boar: ARMOR_PLATE,
  iron_wolf: ALLOY,
  myrljos: ALLOY,
  cairn_haugbui: ARMOR_PLATE,
  hrimkind: ALLOY,
  fallen_dvergr: ALLOY,
  cave_troll: ARMOR_PLATE,
  abyss_wyrmling: ALLOY,
};

/** Monnaie de chasse du troisième palier, par type de monstre. */
const HUNT_CURRENCY: Record<MonsterTypeId, number> = {
  moss_wight: 4,
  root_grub: 4,
  mani_hare: 5,
  rime_boar: 6,
  iron_wolf: 10,
  myrljos: 12,
  cairn_haugbui: 14,
  hrimkind: 20,
  fallen_dvergr: 18,
  cave_troll: 26,
  abyss_wyrmling: 30,
};

/** Âme de chaque type de monstre (convention : `soul_<type>`). */
export function soulOf(monsterType: MonsterTypeId): ItemDefId {
  return `soul_${monsterType}`;
}

function huntFor(monsterType: MonsterTypeId, level: number): HuntDef {
  const soul = ITEMS_BY_ID.get(soulOf(monsterType));
  if (!soul || soul.kind !== "soul") throw new Error(`âme manquante pour ${monsterType}`);
  const cycle = CYCLE_BY_SOUL_RARITY[soul.rarity] ?? 150;
  return {
    monsterType,
    cycle,
    tiers: [
      { at: 0.25, reward: { kind: "item", item: METAL[monsterType] ?? (soul.location === "weapon" ? ALLOY : ARMOR_PLATE), quantity: 1 } },
      { at: 0.5, reward: { kind: "currency", amount: 35 * level } },
      { at: 0.75, reward: { kind: "huntCurrency", amount: HUNT_CURRENCY[monsterType] ?? level } },
      { at: 1, reward: { kind: "item", item: soul.id, quantity: 1 } },
    ],
  };
}

/** Serviteurs de boss (contrat 2.13) : aucun palier, ils ne comptent pas comme victoires. */
export const HUNTS: ReadonlyMap<MonsterTypeId, HuntDef> = new Map(MONSTER_TYPES.filter((m) => !m.escort).map((m) => [m.id, huntFor(m.id, m.level)]));

/** Paliers tels qu'envoyés au client dans `MonsterTypeInfo.hunt`. */
export function huntInfo(monsterType: MonsterTypeId): HuntInfo {
  const def = HUNTS.get(monsterType);
  if (!def && MONSTER_TYPES.some((m) => m.id === monsterType && m.escort)) return { cycle: 0, cycleGrowth: CYCLE_GROWTH, tiers: [] };
  if (!def) throw new Error(`paliers de chasse manquants pour ${monsterType}`);
  return {
    cycle: def.cycle,
    cycleGrowth: CYCLE_GROWTH,
    tiers: def.tiers.map((t) => ({ at: t.at, reward: rewardInfo(t.reward) })),
  };
}

function rewardInfo(r: HuntReward): HuntRewardInfo {
  if (r.kind !== "item") return { ...r };
  const item = ITEMS_BY_ID.get(r.item)!;
  return { kind: "item", item: item.id, name: item.name, rarity: item.kind === "equipment" ? "common" : item.rarity, quantity: r.quantity };
}
