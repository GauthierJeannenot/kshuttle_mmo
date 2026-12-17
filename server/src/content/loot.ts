/**
 * Tables de butin par type de monstre (contrat 2.9). Chaque entrée est tirée indépendamment.
 * Butin individuel : seul le joueur qui a attribué le monstre (premier frappeur) le reçoit.
 *
 * Les monstres ne lâchent que des composants de forge (dont les pierres élémentaires, selon leur élément), leur âme (0,01 %, comme les cartes de Ragnarok)
 * et, très rarement, la version à emplacements d'âme d'un équipement de leur zone (0,01 % ; 5 % sur un boss).
 * Boss (contrat 2.13) : table normale partagée dans le groupe vainqueur, table MVP (`MVP_LOOT_TABLES`) pour son
 * meilleur dégât ; les serviteurs ne lâchent rien.
 */

import type { ItemDefId, MonsterTypeId } from "../../../shared/protocol.ts";

export interface LootEntry {
  /** Objet précis ; absent avec `slottedFromZone`. */
  item?: ItemDefId;
  /** Probabilité de tirage, de 0 à 1. */
  chance: number;
  /** Quantité (composants et âmes) : de `min` à `max`, 1 par défaut. */
  min?: number;
  max?: number;
  /** Équipement : version à emplacements d'âme (ceux de son modèle). */
  slotted?: boolean;
  /** Tirer la version à emplacements d'un équipement au hasard parmi ceux de cette zone (1 à 3). */
  slottedFromZone?: number;
}

/** Chance d'une âme par victoire (carte de Ragnarok : 0,01 %). */
export const SOUL_CHANCE = 0.0001;
/** Chance d'une pierre élémentaire, lâchée par les monstres de son élément (Ragnarok : 0,1 à 1 %). */
export const STONE_CHANCE = 0.005;
/** Chance d'un équipement à emplacements par victoire sur un monstre ordinaire / un boss. */
export const SLOTTED_CHANCE = 0.0001;
export const BOSS_SLOTTED_CHANCE = 0.05;
/** Composant de forge d'un boss : table normale / table MVP (contrat 2.13). */
export const BOSS_CORE_CHANCE = 0.97;
export const MVP_CORE_CHANCE = 0.5;

export const LOOT_TABLES: Record<MonsterTypeId, LootEntry[]> = {
  moss_wight: [
    { item: "rime_stone", chance: STONE_CHANCE },
    { item: "glowmoss_tuft", chance: 0.7, min: 1, max: 2 },
    { item: "root_dew", chance: 0.12 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_moss_wight", chance: SOUL_CHANCE },
    { slottedFromZone: 1, chance: SLOTTED_CHANCE },
  ],
  rime_boar: [
    { item: "bedrock_stone", chance: STONE_CHANCE },
    { item: "rime_tusk", chance: 0.6, min: 1, max: 2 },
    { item: "frosted_hide", chance: 0.45 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_rime_boar", chance: SOUL_CHANCE },
    { slottedFromZone: 1, chance: SLOTTED_CHANCE },
  ],
  iron_wolf: [
    { item: "ember_stone", chance: STONE_CHANCE },
    { item: "iron_fang", chance: 0.6, min: 1, max: 3 },
    { item: "dusk_pelt", chance: 0.2 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_iron_wolf", chance: SOUL_CHANCE },
    { slottedFromZone: 1, chance: SLOTTED_CHANCE },
  ],
  myrljos: [
    { item: "rime_stone", chance: STONE_CHANCE },
    { item: "bog_glimmer", chance: 0.65, min: 1, max: 2 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_myrljos", chance: SOUL_CHANCE },
    { slottedFromZone: 2, chance: SLOTTED_CHANCE },
  ],
  cairn_haugbui: [
    { item: "cairn_stone", chance: 0.6, min: 1, max: 2 },
    { item: "barrow_dust", chance: 0.2 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_cairn_haugbui", chance: SOUL_CHANCE },
    { slottedFromZone: 2, chance: SLOTTED_CHANCE },
  ],
  hrimkind: [
    { item: "gale_stone", chance: STONE_CHANCE },
    { item: "rime_shard", chance: 0.6, min: 1, max: 3 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_hrimkind", chance: SOUL_CHANCE },
    { slottedFromZone: 2, chance: SLOTTED_CHANCE },
  ],
  fallen_dvergr: [
    { item: "ember_stone", chance: STONE_CHANCE },
    { item: "black_iron", chance: 0.65, min: 1, max: 2 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_fallen_dvergr", chance: SOUL_CHANCE },
    { slottedFromZone: 3, chance: SLOTTED_CHANCE },
  ],
  cave_troll: [
    { item: "bedrock_stone", chance: STONE_CHANCE },
    { item: "troll_hide", chance: 0.6, min: 1, max: 2 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_cave_troll", chance: SOUL_CHANCE },
    { slottedFromZone: 3, chance: SLOTTED_CHANCE },
  ],
  // Boss : composant de forge exclusif 97 % (comme l'Emblème héroïque d'Orc Hero), objet à emplacements 5 %, âme.
  eldklo: [
    { item: "boss_core_z1", chance: BOSS_CORE_CHANCE },
    { slottedFromZone: 1, chance: BOSS_SLOTTED_CHANCE },
    { item: "soul_eldklo", chance: SOUL_CHANCE },
  ],
  hati: [
    { item: "boss_core_z2", chance: BOSS_CORE_CHANCE },
    { slottedFromZone: 2, chance: BOSS_SLOTTED_CHANCE },
    { item: "soul_hati", chance: SOUL_CHANCE },
  ],
  brokkr: [
    { item: "boss_core_z3", chance: BOSS_CORE_CHANCE },
    { slottedFromZone: 3, chance: BOSS_SLOTTED_CHANCE },
    { item: "soul_brokkr", chance: SOUL_CHANCE },
  ],
  abyss_wyrmling: [
    { item: "wyrm_scale", chance: 0.6, min: 1, max: 3 },
    { item: "ember_heart", chance: 0.2 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_abyss_wyrmling", chance: SOUL_CHANCE },
    { slottedFromZone: 3, chance: SLOTTED_CHANCE },
  ],
};

/** Table MVP des boss (contrat 2.13), tirée pour le seul MVP : second composant 50 %, objet à emplacements 5 %. */
export const MVP_LOOT_TABLES: Record<MonsterTypeId, LootEntry[]> = {
  eldklo: [
    { item: "boss_core_z1", chance: MVP_CORE_CHANCE },
    { slottedFromZone: 1, chance: BOSS_SLOTTED_CHANCE },
  ],
  hati: [
    { item: "boss_core_z2", chance: MVP_CORE_CHANCE },
    { slottedFromZone: 2, chance: BOSS_SLOTTED_CHANCE },
  ],
  brokkr: [
    { item: "boss_core_z3", chance: MVP_CORE_CHANCE },
    { slottedFromZone: 3, chance: BOSS_SLOTTED_CHANCE },
  ],
};
