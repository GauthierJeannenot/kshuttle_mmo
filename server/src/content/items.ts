/**
 * Définitions d'objets : composants d'artisanat, équipement, âmes, consommables.
 *
 * Les monstres ne lâchent que les trois premières sortes, jamais d'objet à revendre.
 * Les consommables (potions) s'achètent à la boutique (voir `shop.ts`).
 * Équipement : statistiques de base fixes, plus un bonus aléatoire selon la rareté
 * (voir `EQUIPMENT_BONUS`). Les âmes n'ont pas encore d'effet (emplacements d'âmes à venir).
 */

import type { EquipSlot, ItemDefId, ItemInstance, Rarity, StatKey } from "../../../shared/protocol.ts";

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
  /**
   * Statistiques de base fixes et connues. Sur une arme, `atk` est l'ATK d'arme (jet avec DEX) ;
   * ailleurs, une ATK fixe ajoutée à l'ATK de statut.
   */
  base: Partial<Record<StatKey, number>>;
  /** Statistiques que le bonus aléatoire peut augmenter. */
  bonusPool: LegacyStatKey[];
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

/** Stats de l'ancien système, encore utilisées par le catalogue de transition (le lot itémisation le remplacera). */
export type LegacyStatKey = "maxHp" | "atk" | "def" | "matk" | "int";

/** Un bonus de PV max vaut plus de points qu'un bonus d'attaque ; un point d'INT vaut 3 points de soin d'avant. */
export const BONUS_STAT_SCALE: Record<LegacyStatKey, number> = { maxHp: 6, atk: 1, def: 1, matk: 1, int: 1 / 3 };

/** ATK d'arme = 3 × l'ancienne attaque d'arme, pour se rapprocher des armes de Ragnarok (Couteau 17, Épée 25…). */
export const LEGACY_WEAPON_ATK_SCALE = 3;

/**
 * Convertit des stats d'objet de l'ancien système (contrat 2.6 et avant) : attaque → ATK (× 3 sur une arme),
 * défense → DEF, puissance → MATK, soin → INT (÷ 3), PV → PV max. Les clés déjà nouvelles passent telles quelles.
 */
export function convertLegacyStats(stats: Record<string, number>, weapon = false): Partial<Record<StatKey, number>> {
  const out: Partial<Record<StatKey, number>> = {};
  const add = (k: StatKey, v: number) => {
    if (v) out[k] = (out[k] ?? 0) + v;
  };
  for (const [k, v] of Object.entries(stats)) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    if (k === "attack") add("atk", weapon ? v * LEGACY_WEAPON_ATK_SCALE : v);
    else if (k === "defense") add("def", v);
    else if (k === "power") add("matk", v);
    else if (k === "heal") add("int", Math.max(1, Math.round(v / 3)));
    else add(k as StatKey, v);
  }
  return out;
}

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
  { id: "ash_blade", name: "Lame de frêne", kind: "equipment", slot: "weapon", base: { atk: 15 }, bonusPool: ["atk", "matk"], tier: 1 },
  { id: "seidr_wand", name: "Baguette de seiðr", kind: "equipment", slot: "weapon", base: { matk: 5, int: 1 }, bonusPool: ["matk", "int"], tier: 1 },
  { id: "moss_hood", name: "Capuche de mousse", kind: "equipment", slot: "head", base: { def: 2, maxHp: 10 }, bonusPool: ["def", "maxHp", "int"], tier: 1 },
  { id: "rime_tunic", name: "Tunique de givre", kind: "equipment", slot: "body", base: { def: 4, maxHp: 20 }, bonusPool: ["def", "maxHp"], tier: 1.5 },
  { id: "fang_gauntlets", name: "Gantelets à crocs", kind: "equipment", slot: "hands", base: { atk: 3, def: 1 }, bonusPool: ["atk", "def"], tier: 1.5 },
  { id: "rime_boots", name: "Bottes de givre", kind: "equipment", slot: "feet", base: { def: 2, maxHp: 12 }, bonusPool: ["def", "maxHp", "atk"], tier: 1.5 },
  { id: "ash_rune_charm", name: "Charme runique de frêne", kind: "equipment", slot: "accessory", base: { int: 1, maxHp: 15 }, bonusPool: ["int", "matk", "maxHp"], tier: 1 },
  { id: "ironwood_spear", name: "Lance de bois-de-fer", kind: "equipment", slot: "weapon", base: { atk: 33, def: 1 }, bonusPool: ["atk", "def", "maxHp"], tier: 2 },
  { id: "wolfjaw_ring", name: "Anneau mâchoire-de-louve", kind: "equipment", slot: "accessory", base: { atk: 4, matk: 4 }, bonusPool: ["atk", "matk"], tier: 2 },
  // Palier 3 : Hrímheiðr
  { id: "rime_axe", name: "Hache de givre", kind: "equipment", slot: "weapon", base: { atk: 54, def: 2 }, bonusPool: ["atk", "def", "maxHp"], tier: 3 },
  { id: "cairn_staff", name: "Bâton de cairn", kind: "equipment", slot: "weapon", base: { matk: 16, int: 3 }, bonusPool: ["matk", "int"], tier: 3 },
  { id: "barrow_helm", name: "Heaume du tertre", kind: "equipment", slot: "head", base: { def: 6, maxHp: 40 }, bonusPool: ["def", "maxHp", "int"], tier: 3 },
  { id: "frostweave_mail", name: "Cotte tissée de givre", kind: "equipment", slot: "body", base: { def: 10, maxHp: 60 }, bonusPool: ["def", "maxHp"], tier: 3 },
  { id: "bog_gloves", name: "Gants des tourbières", kind: "equipment", slot: "hands", base: { atk: 7, matk: 5 }, bonusPool: ["atk", "matk", "def"], tier: 3 },
  { id: "moor_boots", name: "Bottes de la lande", kind: "equipment", slot: "feet", base: { def: 5, maxHp: 35 }, bonusPool: ["def", "maxHp", "atk"], tier: 3 },
  { id: "will_o_charm", name: "Charme du feu-follet", kind: "equipment", slot: "accessory", base: { matk: 7, int: 2 }, bonusPool: ["matk", "int", "maxHp"], tier: 3 },
  // Palier 4 : Niðafjöll
  { id: "dvergr_hammer", name: "Marteau de dvergr", kind: "equipment", slot: "weapon", base: { atk: 81, def: 4 }, bonusPool: ["atk", "def", "maxHp"], tier: 4 },
  { id: "ember_rod", name: "Sceptre de braise", kind: "equipment", slot: "weapon", base: { matk: 25, int: 5 }, bonusPool: ["matk", "int"], tier: 4 },
  { id: "black_iron_helm", name: "Heaume de fer noir", kind: "equipment", slot: "head", base: { def: 10, maxHp: 70 }, bonusPool: ["def", "maxHp", "int"], tier: 4 },
  { id: "trollhide_coat", name: "Manteau en peau de troll", kind: "equipment", slot: "body", base: { def: 15, maxHp: 110 }, bonusPool: ["def", "maxHp"], tier: 4 },
  { id: "forge_gauntlets", name: "Gantelets de forge", kind: "equipment", slot: "hands", base: { atk: 11, matk: 8 }, bonusPool: ["atk", "matk", "def"], tier: 4 },
  { id: "deepstone_boots", name: "Bottes de pierre-profonde", kind: "equipment", slot: "feet", base: { def: 8, maxHp: 60 }, bonusPool: ["def", "maxHp", "atk"], tier: 4 },
  { id: "wyrmscale_amulet", name: "Amulette d'écaille de wyrm", kind: "equipment", slot: "accessory", base: { atk: 9, matk: 9, maxHp: 30 }, bonusPool: ["atk", "matk", "maxHp"], tier: 4 },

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
