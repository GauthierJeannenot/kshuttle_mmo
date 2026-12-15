/**
 * Inventaire et équipement, sans rendu : tri, comparaison avec l'objet porté, résumés.
 */
import type { EquipSlot, ItemInstance, SelfState, StatName } from "../../../shared/protocol";
import { RARITY_RANK, SLOT_ORDER, STAT_LABELS, STAT_ORDER } from "./labels";

const KIND_ORDER: Record<ItemInstance["kind"], number> = { equipment: 0, consumable: 1, material: 2, soul: 3 };

/** Équipement d'abord, puis consommables, matériaux et âmes ; rareté décroissante ; nom. */
export function sortInventory(items: readonly ItemInstance[]): ItemInstance[] {
  return [...items].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity] ||
      a.name.localeCompare(b.name, "fr"),
  );
}

export function isEquippable(item: ItemInstance): item is ItemInstance & { slot: EquipSlot } {
  return item.kind === "equipment" && item.slot !== undefined;
}

/** Écart de statistiques si l'on remplaçait l'objet porté par `item` (positif = mieux). */
export function statDelta(item: ItemInstance, equipped: ItemInstance | undefined): Partial<Record<StatName, number>> {
  const out: Partial<Record<StatName, number>> = {};
  for (const stat of STAT_ORDER) {
    const d = (item.stats?.[stat] ?? 0) - (equipped?.stats?.[stat] ?? 0);
    if (d !== 0) out[stat] = d;
  }
  return out;
}

/** « Attaque +4, Défense +2 » */
export function formatStats(stats: Partial<Record<StatName, number>> | undefined): string {
  if (!stats) return "";
  return STAT_ORDER.filter((s) => stats[s] !== undefined && stats[s] !== 0)
    .map((s) => `${STAT_LABELS[s]} ${stats[s]! > 0 ? "+" : ""}${stats[s]}`)
    .join(", ");
}

/** Emplacements dans l'ordre d'affichage, avec l'objet porté s'il y en a un. */
export function equipmentSlots(equipment: SelfState["equipment"]): { slot: EquipSlot; item: ItemInstance | undefined }[] {
  return SLOT_ORDER.map((slot) => ({ slot, item: equipment[slot] }));
}

/** Objets de l'inventaire qui peuvent aller dans `slot`. */
export function candidatesFor(items: readonly ItemInstance[], slot: EquipSlot): ItemInstance[] {
  return sortInventory(items.filter((i) => isEquippable(i) && i.slot === slot));
}

/**
 * Différence entre deux inventaires, pour signaler les nouveautés : quantité gagnée par `uid`.
 * Sert à marquer les objets « nouveaux » dans le panneau.
 */
export function gainedItems(before: readonly ItemInstance[], after: readonly ItemInstance[]): Map<string, number> {
  const prev = new Map(before.map((i) => [i.uid, i.quantity]));
  const out = new Map<string, number>();
  for (const i of after) {
    const gain = i.quantity - (prev.get(i.uid) ?? 0);
    if (gain > 0) out.set(i.uid, gain);
  }
  return out;
}
