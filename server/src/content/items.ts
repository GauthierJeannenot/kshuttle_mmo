/**
 * Définitions d'objets : composants d'artisanat, équipement, âmes.
 *
 * Les monstres ne lâchent que ces trois sortes d'objets, jamais d'objet à revendre.
 * Équipement : statistiques de base fixes, plus un bonus aléatoire selon la rareté
 * (voir `EQUIPMENT_BONUS`). Les âmes n'ont pas encore d'effet (emplacements d'âmes à venir).
 */

import type { EquipSlot, ItemDefId, ItemInstance, Rarity, StatName } from "../../../shared/protocol.ts";

interface BaseDef {
  id: ItemDefId;
  name: string;
}

export interface MaterialDef extends BaseDef {
  kind: "material";
  rarity: Rarity;
}

export interface SoulDef extends BaseDef {
  kind: "soul";
  rarity: Rarity;
}

export interface EquipmentDef extends BaseDef {
  kind: "equipment";
  slot: EquipSlot;
  /** Statistiques de base fixes et connues. */
  base: Partial<Record<StatName, number>>;
  /** Statistiques que le bonus aléatoire peut augmenter. */
  bonusPool: StatName[];
  /** Multiplicateur du bonus aléatoire (objets de plus haut niveau = bonus plus gros). */
  tier: number;
}

export type ItemDef = MaterialDef | SoulDef | EquipmentDef;

/** Bonus aléatoire par rareté : `rolls` tirages d'une stat du `bonusPool`, chacun de `min` à `max` × `tier`. */
export const EQUIPMENT_BONUS: Partial<Record<Rarity, { rolls: number; min: number; max: number }>> = {
  common: { rolls: 1, min: 1, max: 2 },
  uncommon: { rolls: 2, min: 2, max: 4 },
};

/** Un bonus de PV max vaut plus de points qu'un bonus d'attaque. */
export const BONUS_STAT_SCALE: Record<StatName, number> = { maxHp: 6, attack: 1, defense: 1, power: 1, heal: 1 };

export const ITEMS: ItemDef[] = [
  // --- Composants d'artisanat -------------------------------------------
  { id: "glowmoss_tuft", name: "Touffe de mousse-lueur", kind: "material", rarity: "common" },
  { id: "root_dew", name: "Rosée des racines", kind: "material", rarity: "uncommon" },
  { id: "rime_tusk", name: "Défense givrée", kind: "material", rarity: "common" },
  { id: "frosted_hide", name: "Cuir givré", kind: "material", rarity: "common" },
  { id: "iron_fang", name: "Croc de fer", kind: "material", rarity: "common" },
  { id: "dusk_pelt", name: "Fourrure crépusculaire", kind: "material", rarity: "uncommon" },

  // --- Équipement -------------------------------------------------------
  { id: "ash_blade", name: "Lame de frêne", kind: "equipment", slot: "weapon", base: { attack: 5 }, bonusPool: ["attack", "power"], tier: 1 },
  { id: "seidr_wand", name: "Baguette de seiðr", kind: "equipment", slot: "weapon", base: { power: 5, heal: 3 }, bonusPool: ["power", "heal"], tier: 1 },
  { id: "moss_hood", name: "Capuche de mousse", kind: "equipment", slot: "head", base: { defense: 2, maxHp: 10 }, bonusPool: ["defense", "maxHp", "heal"], tier: 1 },
  { id: "rime_tunic", name: "Tunique de givre", kind: "equipment", slot: "body", base: { defense: 4, maxHp: 20 }, bonusPool: ["defense", "maxHp"], tier: 1.5 },
  { id: "fang_gauntlets", name: "Gantelets à crocs", kind: "equipment", slot: "hands", base: { attack: 3, defense: 1 }, bonusPool: ["attack", "defense"], tier: 1.5 },
  { id: "rime_boots", name: "Bottes de givre", kind: "equipment", slot: "feet", base: { defense: 2, maxHp: 12 }, bonusPool: ["defense", "maxHp", "attack"], tier: 1.5 },
  { id: "ash_rune_charm", name: "Charme runique de frêne", kind: "equipment", slot: "accessory", base: { heal: 3, maxHp: 15 }, bonusPool: ["heal", "power", "maxHp"], tier: 1 },
  { id: "ironwood_spear", name: "Lance de bois-de-fer", kind: "equipment", slot: "weapon", base: { attack: 11, defense: 1 }, bonusPool: ["attack", "defense", "maxHp"], tier: 2 },
  { id: "wolfjaw_ring", name: "Anneau mâchoire-de-louve", kind: "equipment", slot: "accessory", base: { attack: 4, power: 4 }, bonusPool: ["attack", "power"], tier: 2 },

  // --- Âmes de monstres (rares) ------------------------------------------
  { id: "soul_moss_wight", name: "Âme de vættelin des mousses", kind: "soul", rarity: "rare" },
  { id: "soul_rime_boar", name: "Âme de grisgivre", kind: "soul", rarity: "rare" },
  { id: "soul_iron_wolf", name: "Âme de louve de Járnviðr", kind: "soul", rarity: "epic" },
];

export const ITEMS_BY_ID: ReadonlyMap<ItemDefId, ItemDef> = new Map(ITEMS.map((i) => [i.id, i]));

/** Un objet de cette sorte s'empile (même définition = une seule entrée d'inventaire). */
export function isStackable(kind: ItemInstance["kind"]): boolean {
  return kind !== "equipment";
}
