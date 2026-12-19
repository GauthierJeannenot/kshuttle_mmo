/**
 * Tables de butin par type de monstre (contrat 2.9). Chaque entrée est tirée indépendamment.
 * Butin individuel : seul le joueur qui a attribué le monstre (premier frappeur) le reçoit.
 *
 * Les monstres lâchent des composants de forge (dont les pierres élémentaires, selon leur élément), leur âme (0,01 %, comme les cartes de Ragnarok),
 * les armes sans emplacement de leur niveau (taux calé sur le temps de chasse, voir `weaponDrops`)
 * et, très rarement, la version à emplacements d'âme d'un équipement de leur zone (0,01 % ; 5 % sur un boss).
 * Boss (contrat 2.13) : table normale partagée dans le groupe vainqueur, table MVP (`MVP_LOOT_TABLES`) pour son
 * meilleur dégât ; les serviteurs ne lâchent rien.
 */

import type { ItemDefId, MonsterTypeId } from "../../../shared/protocol.ts";
import { ITEMS, tierZone, type EquipmentDef } from "./items.ts";
import { MONSTER_TYPES_BY_ID } from "./monsters.ts";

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
  /** Arme sans emplacement (`weaponDrops`) : tirée sur un flux de hasard à part (voir `World.weaponDropRng`). */
  weaponDrop?: true;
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

/** Composants, âmes et équipements à emplacements ; les armes sans emplacement s'y ajoutent plus bas. */
const BASE_LOOT_TABLES: Record<MonsterTypeId, LootEntry[]> = {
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

// ---------------------------------------------------------------------------
// Temps de chasse de référence (choix de Gauthier du 19/12/2026)
// ---------------------------------------------------------------------------

/**
 * Victoires par heure d'un joueur seul qui ne chasse que ce monstre, et sa zone : médiane mesurée au bot
 * (19/12/2026, `sim-butin.ts` avec `TARGETS=<monstre>`, 6 classes de départ au niveau 9 / 17, 6 évolutions au
 * niveau 26). Sert à caler les recettes d'armes, le coût des affixes et le taux de chute des armes.
 */
export const REFERENCE_KILLS_PER_HOUR: Partial<Record<MonsterTypeId, { zone: 1 | 2 | 3; kills: number }>> = {
  moss_wight: { zone: 1, kills: 1670 },
  rime_boar: { zone: 1, kills: 500 },
  iron_wolf: { zone: 1, kills: 520 },
  myrljos: { zone: 2, kills: 430 },
  cairn_haugbui: { zone: 2, kills: 640 },
  hrimkind: { zone: 2, kills: 140 },
  fallen_dvergr: { zone: 3, kills: 480 },
  cave_troll: { zone: 3, kills: 190 },
  abyss_wyrmling: { zone: 3, kills: 210 },
};

/** Meilleure source d'un composant : le monstre qui en donne le plus par heure de chasse ciblée. */
export function componentSource(item: ItemDefId): { monster: MonsterTypeId; perHour: number } | undefined {
  let best: { monster: MonsterTypeId; perHour: number } | undefined;
  for (const [monster, entries] of Object.entries(BASE_LOOT_TABLES) as Array<[MonsterTypeId, LootEntry[]]>) {
    const ref = REFERENCE_KILLS_PER_HOUR[monster];
    if (!ref) continue;
    for (const e of entries) {
      if (e.item !== item) continue;
      const perHour = ref.kills * e.chance * ((e.min ?? 1) + (e.max ?? e.min ?? 1)) / 2;
      if (!best || perHour > best.perHour) best = { monster, perHour };
    }
  }
  return best;
}

/**
 * Minutes de chasse pour réunir ces composants : les composants d'un même monstre tombent ensemble (le plus long
 * compte), ceux de monstres différents se chassent l'un après l'autre (les temps s'ajoutent).
 */
export function farmMinutes(materials: Array<{ item: ItemDefId; quantity: number }>): number {
  const byMonster = new Map<MonsterTypeId, number>();
  for (const m of materials) {
    const src = componentSource(m.item);
    if (!src) continue;
    byMonster.set(src.monster, Math.max(byMonster.get(src.monster) ?? 0, (60 * m.quantity) / src.perHour));
  }
  let total = 0;
  for (const t of byMonster.values()) total += t;
  return total;
}

/**
 * Temps de chasse visé pour les composants d'un équipement fabriqué (Gauthier, 19/12) : de plus en plus long avec
 * le niveau requis et le prix de l'objet. 10 min + 1 min par 10 ◉ de valeur (Lame de frêne 10 min, Hache
 * d'abordage 37 min, armes de niveau 2 : 1 à 2,5 h, armes de niveau 3 : 3 à 4,5 h). Armures et accessoires idem.
 */
export function craftFarmMinutes(def: EquipmentDef): number {
  return 10 + def.value / 10;
}

/** Temps de chasse visé pour le composant de « Forger les affixes », à tous les paliers (Gauthier, 19/12). */
export const AFFIX_FARM_MINUTES = 60;

/** Voir une arme tomber demande environ ce multiple du temps de chasse de ses composants. */
export const WEAPON_DROP_FARM_FACTOR = 2;

/**
 * Monstres qui lâchent une arme sans emplacement (Gauthier, 19/12) : ceux de la zone de l'arme dont le niveau est
 * le plus proche de son niveau requis (le plus proche, plus ceux à 2 niveaux d'écart de lui). Les armes de palier 1
 * (niveau requis 1 à 4) sont réparties par prix entre les monstres de Járnviðr, de la moins chère sur le plus faible
 * à la plus chère sur le plus fort (Gauthier, 19/12), pour qu'un seul monstre ne les lâche pas toutes. Le taux est
 * calé pour qu'un joueur qui chasse l'un d'eux voie l'arme tomber en `WEAPON_DROP_FARM_FACTOR` × le temps de chasse
 * de sa fabrication.
 */
function weaponDrops(): Array<{ monster: MonsterTypeId; entry: LootEntry }> {
  const out: Array<{ monster: MonsterTypeId; entry: LootEntry }> = [];
  const refs = Object.entries(REFERENCE_KILLS_PER_HOUR) as Array<[MonsterTypeId, { zone: number; kills: number }]>;
  const levelOf = (id: MonsterTypeId): number => MONSTER_TYPES_BY_ID.get(id)?.level ?? 0;
  const push = (def: EquipmentDef, monster: MonsterTypeId, kills: number): void => {
    const victories = (kills * WEAPON_DROP_FARM_FACTOR * craftFarmMinutes(def)) / 60;
    out.push({ monster, entry: { item: def.id, chance: Math.round(1e6 / victories) / 1e6, weaponDrop: true } });
  };
  const weapons = ITEMS.filter((d): d is EquipmentDef => d.kind === "equipment" && !!d.weapon);
  // Palier 1 : répartition par prix sur les monstres de la zone 1, du plus faible au plus fort.
  const tier1 = weapons.filter((d) => d.tier === 1).sort((a, b) => a.value - b.value || a.id.localeCompare(b.id));
  const zone1 = refs.filter(([, r]) => r.zone === 1).sort(([a], [b]) => levelOf(a) - levelOf(b));
  tier1.forEach((def, i) => {
    const [monster, r] = zone1[Math.floor((i * zone1.length) / tier1.length)]!;
    push(def, monster, r.kills);
  });
  for (const def of weapons) {
    if (def.tier === 1) continue;
    const candidates = refs
      .filter(([, r]) => r.zone === tierZone(def.tier))
      .map(([id, r]) => ({ id, kills: r.kills, gap: Math.abs(levelOf(id) - def.minLevel) }));
    const closest = Math.min(...candidates.map((c) => c.gap));
    for (const c of candidates.filter((c) => c.gap <= closest + 2)) push(def, c.id, c.kills);
  }
  return out;
}

export const LOOT_TABLES: Record<MonsterTypeId, LootEntry[]> = Object.fromEntries(
  Object.entries(BASE_LOOT_TABLES).map(([id, entries]) => [id, [...entries]]),
) as Record<MonsterTypeId, LootEntry[]>;
for (const { monster, entry } of weaponDrops()) LOOT_TABLES[monster]?.push(entry);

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
