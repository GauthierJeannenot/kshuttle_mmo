/**
 * Recettes de fabrication (contrat 2.9) : chaque équipement se fabrique avec des composants de sa zone et de
 * la monnaie ; sa version à emplacements d'âme demande en plus un composant que seuls les boss lâchent.
 *
 * Composants par palier et par famille d'objet (armes, protections, accessoires), quantités croissantes.
 * Coût en monnaie : un quart de la valeur de l'objet (le double pour la version à emplacements).
 */

import { FORGE_ELEMENT_STONES, type ItemDefId } from "../../../shared/protocol.ts";
import { ITEMS, tierZone, type EquipmentDef } from "./items.ts";
import { AFFIX_FARM_MINUTES, componentSource, farmMinutes, weaponFarmMinutes } from "./loot.ts";

export interface RecipeDef {
  id: string;
  item: ItemDefId;
  materials: Array<{ item: ItemDefId; quantity: number }>;
  currency: number;
  minLevel: number;
  /** Version à emplacements d'âme (composant de boss). */
  slotted: boolean;
  /** Potion de l'Alchimiste (2.19) : compétence exigée de la classe active et difficulté (points de chance en moins). */
  potion?: { skill: string; level: number; difficulty: number; fixedChance?: number };
}

type Family = "weapon" | "armor" | "accessory";

/** Composants par famille et par palier (1 à 4). */
const MATERIALS: Record<Family, Record<1 | 2 | 3 | 4, Array<[ItemDefId, number]>>> = {
  weapon: {
    1: [["rime_tusk", 4], ["glowmoss_tuft", 2]],
    2: [["iron_fang", 5], ["frosted_hide", 2], ["dusk_pelt", 1]],
    3: [["rime_shard", 5], ["cairn_stone", 3], ["barrow_dust", 1]],
    4: [["black_iron", 6], ["wyrm_scale", 2], ["ember_heart", 2]],
  },
  armor: {
    1: [["frosted_hide", 3], ["glowmoss_tuft", 2]],
    2: [["frosted_hide", 4], ["iron_fang", 2], ["dusk_pelt", 1]],
    3: [["cairn_stone", 4], ["bog_glimmer", 3], ["barrow_dust", 1]],
    4: [["troll_hide", 5], ["black_iron", 2], ["ember_heart", 1]],
  },
  accessory: {
    1: [["glowmoss_tuft", 4], ["root_dew", 1]],
    2: [["iron_fang", 3], ["dusk_pelt", 2]],
    3: [["bog_glimmer", 4], ["barrow_dust", 2]],
    4: [["wyrm_scale", 4], ["ember_heart", 2]],
  },
};

export function itemFamily(def: EquipmentDef): Family {
  if (def.weapon) return "weapon";
  if (def.locations.includes("accessory")) return "accessory";
  return "armor";
}

/**
 * Multiplicateur des composants (choix de Gauthier du 18/12/2026) : mesuré au bot, un archer réunissait les
 * composants de son équipement en 10 à 15 min alors qu'une zone dure 1 à 2 h ; ×3 le ramène à environ la moitié
 * du temps passé dans la zone. Les taux de butin ne changent pas ; les composants de boss non plus.
 */
export const RECIPE_MATERIAL_FACTOR = 3;

/**
 * Composants d'une recette ordinaire pour cet objet. Armes (Gauthier, 19/12/2026) : les proportions du palier,
 * multipliées pour que la chasse des composants dure `weaponFarmMinutes` ; armures et accessoires : ×3.
 */
export function baseMaterials(def: EquipmentDef): Array<{ item: ItemDefId; quantity: number }> {
  const base = MATERIALS[itemFamily(def)][def.tier].map(([item, quantity]) => ({ item, quantity }));
  if (!def.weapon) return base.map((m) => ({ ...m, quantity: m.quantity * RECIPE_MATERIAL_FACTOR }));
  const k = weaponFarmMinutes(def) / farmMinutes(base);
  return base.map((m) => ({ ...m, quantity: Math.max(m.quantity, Math.round(m.quantity * k)) }));
}

/** Quantité du composant principal pour « Forger les affixes » : `AFFIX_FARM_MINUTES` de chasse ciblée. */
export function affixMaterialQuantity(item: ItemDefId): number {
  const src = componentSource(item);
  return src ? Math.max(2, Math.round((src.perHour * AFFIX_FARM_MINUTES) / 60)) : 2;
}

function recipesFor(def: EquipmentDef): RecipeDef[] {
  const materials = baseMaterials(def);
  const currency = Math.max(1, Math.round(def.value / 4));
  const out: RecipeDef[] = [{ id: def.id, item: def.id, materials, currency, minLevel: def.minLevel, slotted: false }];
  if (def.slots > 0) {
    out.push({
      id: `${def.id}+slots`,
      item: def.id,
      materials: [...materials, { item: `boss_core_z${tierZone(def.tier)}`, quantity: 1 }],
      currency: currency * 2,
      minLevel: def.minLevel,
      slotted: true,
    });
  }
  return out;
}

/**
 * Potions de l'Alchimiste (2.19, Prepare Potion de Ragnarok) : composants de monstres de la zone où la potion
 * devient utile, un peu de monnaie ; Préparation débloque les recettes par paliers.
 */
function potion(item: ItemDefId, level: number, difficulty: number, currency: number, materials: Array<[ItemDefId, number]>): RecipeDef {
  return {
    id: item,
    item,
    materials: materials.map(([m, quantity]) => ({ item: m, quantity })),
    currency,
    minLevel: 1,
    slotted: false,
    potion: { skill: "prepare_potion", level, difficulty },
  };
}

export const POTION_RECIPES: RecipeDef[] = [
  potion("vigor_draught", 1, 0, 10, [["glowmoss_tuft", 4], ["root_dew", 1]]),
  potion("ember_oil", 3, 5, 15, [["bog_glimmer", 3], ["glowmoss_tuft", 2]]),
  potion("rime_oil", 3, 5, 15, [["rime_tusk", 4], ["frosted_hide", 1]]),
  potion("gale_oil", 3, 5, 15, [["dusk_pelt", 1], ["glowmoss_tuft", 3]]),
  potion("cairn_oil", 3, 5, 15, [["cairn_stone", 3], ["iron_fang", 1]]),
  potion("fury_draught", 5, 10, 30, [["bog_glimmer", 4], ["barrow_dust", 1]]),
  potion("berserkr_draught", 8, 20, 75, [["wyrm_scale", 3], ["ember_heart", 1]]),
];

/** Pierre d'éveil (2.21) : un composant de chaque boss, réussite assurée, avec Appel de l'homoncule. */
export const AWAKENING_RECIPE: RecipeDef = {
  id: "awakening_stone",
  item: "awakening_stone",
  materials: [
    { item: "boss_core_z1", quantity: 1 },
    { item: "boss_core_z2", quantity: 1 },
    { item: "boss_core_z3", quantity: 1 },
  ],
  currency: 2000,
  minLevel: 1,
  slotted: false,
  potion: { skill: "mokkurkalfi_call", level: 1, difficulty: 0, fixedChance: 100 },
};

/**
 * Composants visés par Flair du nain (forgeron) : le composant principal des armes de chaque palier (celui que
 * consomme « Forger les affixes » sur une arme), les pierres élémentaires et les éclats d'étoile de la forge.
 */
export const WEAPON_FORGE_MATERIALS: ReadonlySet<ItemDefId> = new Set<ItemDefId>([
  ...([1, 2, 3, 4] as const).map((t) => MATERIALS.weapon[t][0]![0]),
  ...Object.values(FORGE_ELEMENT_STONES).filter((s): s is ItemDefId => !!s),
  "star_shard",
]);

/** Composants visés par Cueillette (alchimiste) : ceux des potions débloquées à ce niveau de Préparation. */
export function potionMaterials(prepareLevel: number): Set<ItemDefId> {
  const out = new Set<ItemDefId>();
  for (const r of POTION_RECIPES) {
    if (r.potion && r.potion.level <= prepareLevel) for (const m of r.materials) out.add(m.item);
  }
  return out;
}

export const RECIPES: RecipeDef[] = [...ITEMS.flatMap((d) => (d.kind === "equipment" ? recipesFor(d) : [])), ...POTION_RECIPES, AWAKENING_RECIPE];

export const RECIPES_BY_ID: ReadonlyMap<string, RecipeDef> = new Map(RECIPES.map((r) => [r.id, r]));
