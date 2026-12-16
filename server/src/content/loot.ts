/**
 * Tables de butin par type de monstre. Chaque entrée est tirée indépendamment.
 * Butin individuel : seul le joueur qui a attribué le monstre (premier frappeur) le reçoit.
 */

import type { ItemDefId, MonsterTypeId } from "../../../shared/protocol.ts";

export interface LootEntry {
  item: ItemDefId;
  /** Probabilité de tirage, de 0 à 1. */
  chance: number;
  /** Quantité (composants et âmes) : de `min` à `max`, 1 par défaut. */
  min?: number;
  max?: number;
  /** Équipement seulement : probabilité que l'objet soit peu commun plutôt que commun. */
  uncommonChance?: number;
}

export const LOOT_TABLES: Record<MonsterTypeId, LootEntry[]> = {
  moss_wight: [
    { item: "glowmoss_tuft", chance: 0.7, min: 1, max: 2 },
    { item: "root_dew", chance: 0.12 },
    { item: "moss_hood", chance: 0.05, uncommonChance: 0.2 },
    { item: "seidr_wand", chance: 0.03, uncommonChance: 0.2 },
    { item: "ash_rune_charm", chance: 0.03, uncommonChance: 0.2 },
    { item: "ash_blade", chance: 0.03, uncommonChance: 0.2 },
    { item: "soul_moss_wight", chance: 0.008 },
  ],
  rime_boar: [
    { item: "rime_tusk", chance: 0.6, min: 1, max: 2 },
    { item: "frosted_hide", chance: 0.45 },
    { item: "rime_tunic", chance: 0.05, uncommonChance: 0.25 },
    { item: "rime_boots", chance: 0.05, uncommonChance: 0.25 },
    { item: "fang_gauntlets", chance: 0.03, uncommonChance: 0.25 },
    { item: "soul_rime_boar", chance: 0.006 },
  ],
  iron_wolf: [
    { item: "iron_fang", chance: 0.6, min: 1, max: 3 },
    { item: "dusk_pelt", chance: 0.2 },
    { item: "fang_gauntlets", chance: 0.05, uncommonChance: 0.3 },
    { item: "ironwood_spear", chance: 0.04, uncommonChance: 0.3 },
    { item: "wolfjaw_ring", chance: 0.03, uncommonChance: 0.3 },
    { item: "soul_iron_wolf", chance: 0.004 },
  ],
  myrljos: [
    { item: "bog_glimmer", chance: 0.65, min: 1, max: 2 },
    { item: "will_o_charm", chance: 0.04, uncommonChance: 0.3 },
    { item: "cairn_staff", chance: 0.03, uncommonChance: 0.3 },
    { item: "bog_gloves", chance: 0.03, uncommonChance: 0.3 },
    { item: "soul_myrljos", chance: 0.006 },
  ],
  cairn_haugbui: [
    { item: "cairn_stone", chance: 0.6, min: 1, max: 2 },
    { item: "barrow_dust", chance: 0.2 },
    { item: "barrow_helm", chance: 0.05, uncommonChance: 0.3 },
    { item: "frostweave_mail", chance: 0.04, uncommonChance: 0.3 },
    { item: "moor_boots", chance: 0.04, uncommonChance: 0.3 },
    { item: "soul_cairn_haugbui", chance: 0.005 },
  ],
  hrimkind: [
    { item: "rime_shard", chance: 0.6, min: 1, max: 3 },
    { item: "rime_axe", chance: 0.04, uncommonChance: 0.35 },
    { item: "bog_gloves", chance: 0.03, uncommonChance: 0.35 },
    { item: "frostweave_mail", chance: 0.03, uncommonChance: 0.35 },
    { item: "soul_hrimkind", chance: 0.004 },
  ],
  fallen_dvergr: [
    { item: "black_iron", chance: 0.65, min: 1, max: 2 },
    { item: "dvergr_hammer", chance: 0.04, uncommonChance: 0.3 },
    { item: "forge_gauntlets", chance: 0.04, uncommonChance: 0.3 },
    { item: "black_iron_helm", chance: 0.04, uncommonChance: 0.3 },
    { item: "soul_fallen_dvergr", chance: 0.005 },
  ],
  cave_troll: [
    { item: "troll_hide", chance: 0.6, min: 1, max: 2 },
    { item: "trollhide_coat", chance: 0.05, uncommonChance: 0.35 },
    { item: "deepstone_boots", chance: 0.04, uncommonChance: 0.35 },
    { item: "soul_cave_troll", chance: 0.004 },
  ],
  abyss_wyrmling: [
    { item: "wyrm_scale", chance: 0.6, min: 1, max: 3 },
    { item: "ember_heart", chance: 0.2 },
    { item: "ember_rod", chance: 0.04, uncommonChance: 0.4 },
    { item: "wyrmscale_amulet", chance: 0.03, uncommonChance: 0.4 },
    { item: "dvergr_hammer", chance: 0.02, uncommonChance: 0.4 },
    { item: "soul_abyss_wyrmling", chance: 0.003 },
  ],
};
