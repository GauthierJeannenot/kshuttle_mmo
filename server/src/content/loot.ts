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
};
