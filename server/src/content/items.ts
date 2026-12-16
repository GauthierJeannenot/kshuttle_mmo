/**
 * Définitions d'objets : composants d'artisanat, équipement, âmes, consommables.
 *
 * Les monstres ne lâchent que les trois premières sortes, jamais d'objet à revendre.
 * Les consommables (potions) s'achètent à la boutique (voir `shop.ts`).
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

/** Potion de soin : rend `heal` PV d'un coup. Recharge commune à toutes les potions. */
export interface ConsumableDef extends BaseDef {
  kind: "consumable";
  rarity: Rarity;
  heal: number;
  /** Niveau requis pour la boire. */
  minLevel: number;
}

export type ItemDef = MaterialDef | SoulDef | EquipmentDef | ConsumableDef;

/** Recharge commune des potions, en ms. */
export const POTION_COOLDOWN_MS = 10_000;

/** Texte d'aide d'un consommable, affiché dans la boutique et l'inventaire. */
export function consumableDescription(def: ConsumableDef): string {
  const level = def.minLevel > 1 ? ` Niveau ${def.minLevel} requis.` : "";
  return `Rend ${def.heal} PV.${level} Recharge des potions : ${POTION_COOLDOWN_MS / 1000} s.`;
}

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
  { id: "bog_glimmer", name: "Lueur de tourbière", kind: "material", rarity: "common" },
  { id: "cairn_stone", name: "Pierre de cairn", kind: "material", rarity: "common" },
  { id: "barrow_dust", name: "Poussière de tertre", kind: "material", rarity: "uncommon" },
  { id: "rime_shard", name: "Éclat de givre éternel", kind: "material", rarity: "common" },
  { id: "black_iron", name: "Fer noir", kind: "material", rarity: "common" },
  { id: "troll_hide", name: "Peau de troll", kind: "material", rarity: "common" },
  { id: "wyrm_scale", name: "Écaille de wyrm", kind: "material", rarity: "common" },
  { id: "ember_heart", name: "Cœur de braise", kind: "material", rarity: "uncommon" },
  // Métaux d'amélioration, donnés par les paliers de chasse (l'amélioration viendra plus tard).
  { id: "alloy", name: "Alliage", kind: "material", rarity: "rare" },
  { id: "armor_reinforcement", name: "Renfort d'armure", kind: "material", rarity: "rare" },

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
  // Palier 3 : Hrímheiðr
  { id: "rime_axe", name: "Hache de givre", kind: "equipment", slot: "weapon", base: { attack: 18, defense: 2 }, bonusPool: ["attack", "defense", "maxHp"], tier: 3 },
  { id: "cairn_staff", name: "Bâton de cairn", kind: "equipment", slot: "weapon", base: { power: 16, heal: 10 }, bonusPool: ["power", "heal"], tier: 3 },
  { id: "barrow_helm", name: "Heaume du tertre", kind: "equipment", slot: "head", base: { defense: 6, maxHp: 40 }, bonusPool: ["defense", "maxHp", "heal"], tier: 3 },
  { id: "frostweave_mail", name: "Cotte tissée de givre", kind: "equipment", slot: "body", base: { defense: 10, maxHp: 60 }, bonusPool: ["defense", "maxHp"], tier: 3 },
  { id: "bog_gloves", name: "Gants des tourbières", kind: "equipment", slot: "hands", base: { attack: 7, power: 5 }, bonusPool: ["attack", "power", "defense"], tier: 3 },
  { id: "moor_boots", name: "Bottes de la lande", kind: "equipment", slot: "feet", base: { defense: 5, maxHp: 35 }, bonusPool: ["defense", "maxHp", "attack"], tier: 3 },
  { id: "will_o_charm", name: "Charme du feu-follet", kind: "equipment", slot: "accessory", base: { power: 7, heal: 7 }, bonusPool: ["power", "heal", "maxHp"], tier: 3 },
  // Palier 4 : Niðafjöll
  { id: "dvergr_hammer", name: "Marteau de dvergr", kind: "equipment", slot: "weapon", base: { attack: 27, defense: 4 }, bonusPool: ["attack", "defense", "maxHp"], tier: 4 },
  { id: "ember_rod", name: "Sceptre de braise", kind: "equipment", slot: "weapon", base: { power: 25, heal: 15 }, bonusPool: ["power", "heal"], tier: 4 },
  { id: "black_iron_helm", name: "Heaume de fer noir", kind: "equipment", slot: "head", base: { defense: 10, maxHp: 70 }, bonusPool: ["defense", "maxHp", "heal"], tier: 4 },
  { id: "trollhide_coat", name: "Manteau en peau de troll", kind: "equipment", slot: "body", base: { defense: 15, maxHp: 110 }, bonusPool: ["defense", "maxHp"], tier: 4 },
  { id: "forge_gauntlets", name: "Gantelets de forge", kind: "equipment", slot: "hands", base: { attack: 11, power: 8 }, bonusPool: ["attack", "power", "defense"], tier: 4 },
  { id: "deepstone_boots", name: "Bottes de pierre-profonde", kind: "equipment", slot: "feet", base: { defense: 8, maxHp: 60 }, bonusPool: ["defense", "maxHp", "attack"], tier: 4 },
  { id: "wyrmscale_amulet", name: "Amulette d'écaille de wyrm", kind: "equipment", slot: "accessory", base: { attack: 9, power: 9, maxHp: 30 }, bonusPool: ["attack", "power", "maxHp"], tier: 4 },

  // --- Consommables : hydromels de soin, un par zone -----------------------
  { id: "mead_sip", name: "Gorgée d'hydromel", kind: "consumable", rarity: "common", heal: 100, minLevel: 1 },
  { id: "mead_horn", name: "Corne d'hydromel", kind: "consumable", rarity: "common", heal: 250, minLevel: 10 },
  { id: "heidrun_mead", name: "Hydromel de Heiðrún", kind: "consumable", rarity: "uncommon", heal: 500, minLevel: 20 },

  // --- Âmes de monstres (rares) ------------------------------------------
  { id: "soul_moss_wight", name: "Âme de vættelin des mousses", kind: "soul", rarity: "rare" },
  { id: "soul_rime_boar", name: "Âme de grisgivre", kind: "soul", rarity: "rare" },
  { id: "soul_iron_wolf", name: "Âme de louve de Járnviðr", kind: "soul", rarity: "epic" },
  { id: "soul_myrljos", name: "Âme de mýrljós", kind: "soul", rarity: "rare" },
  { id: "soul_cairn_haugbui", name: "Âme de haugbúi", kind: "soul", rarity: "rare" },
  { id: "soul_hrimkind", name: "Âme de hrímkind", kind: "soul", rarity: "epic" },
  { id: "soul_fallen_dvergr", name: "Âme de dvergr déchu", kind: "soul", rarity: "rare" },
  { id: "soul_cave_troll", name: "Âme de troll des cavernes", kind: "soul", rarity: "epic" },
  { id: "soul_abyss_wyrmling", name: "Âme de wyrmeau des abîmes", kind: "soul", rarity: "epic" },
];

export const ITEMS_BY_ID: ReadonlyMap<ItemDefId, ItemDef> = new Map(ITEMS.map((i) => [i.id, i]));

/** Un objet de cette sorte s'empile (même définition = une seule entrée d'inventaire). */
export function isStackable(kind: ItemInstance["kind"]): boolean {
  return kind !== "equipment";
}
