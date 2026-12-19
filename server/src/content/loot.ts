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
import { COMPONENT_RATE_BY_ZONE, COMPONENT_ZONE, ITEMS, tierZone, type EquipmentDef } from "./items.ts";
import { MONSTER_TYPES_BY_ID } from "./monsters.ts";
import { WORLD_LOOT_ZONE } from "./monsters-world.ts";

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
  /** Avec `slottedFromZone` : seulement les équipements de niveau requis inférieur ou égal (les plus hauts sont réservés aux boss). */
  slottedMaxLevel?: number;
  /**
   * Chance de Ragnarok avant les réglages du 19/12/2026 (taux par palier, âmes et emplacements à temps égal). Le tirage
   * garde celle-ci sur le flux de hasard du combat et applique l'écart sur un flux à part (voir `World.rollLoot`).
   */
  roChance?: number;
  /** Arme sans emplacement (`weaponDrops`) : tirée sur un flux de hasard à part (voir `World.weaponDropRng`). */
  weaponDrop?: true;
}

/** Chance d'une âme par victoire (carte de Ragnarok : 0,01 %), sur le monstre le plus rapide à tuer ; voir `SOUL_FARM_HOURS`. */
export const SOUL_CHANCE = 0.0001;
/** Chance d'une pierre élémentaire, lâchée par les monstres de son élément (Ragnarok : 0,1 à 1 %). */
export const STONE_CHANCE = 0.005;
/** Chance d'un équipement à emplacements par victoire sur un monstre ordinaire (le plus rapide à tuer, voir `SLOTTED_FARM_HOURS`) / un boss. */
export const SLOTTED_CHANCE = 0.0001;
/**
 * Versions à emplacements réservées aux boss (Gauthier, 19/12/2026) : à partir de ce niveau requis, les monstres
 * ordinaires ne les lâchent plus ; restent la table du boss de la zone et la forge avec son composant.
 */
export const BOSS_ONLY_SLOTTED_MIN_LEVEL = 27;
export const BOSS_SLOTTED_CHANCE = 0.05;
/** Composant de forge d'un boss : table normale / table MVP (contrat 2.13). */
export const BOSS_CORE_CHANCE = 0.97;
export const MVP_CORE_CHANCE = 0.5;

/**
 * Tables aux taux de Ragnarok. Les taux réels (`BASE_LOOT_TABLES`) en dérivent : composants au taux de leur zone,
 * âmes et équipements à emplacements à temps de chasse égal sur tous les monstres.
 */
const RO_LOOT_TABLES: Record<MonsterTypeId, LootEntry[]> = {
  moss_wight: [
    { item: "rime_stone", chance: STONE_CHANCE },
    { item: "glowmoss_tuft", chance: 0.7, min: 1, max: 2 },
    { item: "root_dew", chance: 0.12 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_moss_wight", chance: SOUL_CHANCE },
    { slottedFromZone: 1, chance: SLOTTED_CHANCE },
  ],
  // Modèles : Fabre (Fluff 65 %, Clover 10 %), Lunatic (Clover 65 %). Plumes, herbes, pommes et carottes non reprises.
  root_grub: [
    { item: "bedrock_stone", chance: STONE_CHANCE },
    { item: "grub_fluff", chance: 0.65 },
    { item: "moon_clover", chance: 0.1 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_root_grub", chance: SOUL_CHANCE },
    { slottedFromZone: 1, chance: SLOTTED_CHANCE },
  ],
  mani_hare: [
    { item: "moon_clover", chance: 0.65 },
    { item: "star_shard", chance: 0.005 },
    { item: "soul_mani_hare", chance: SOUL_CHANCE },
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
// Monde 1-30 calqué sur Ragnarok (choix de Gauthier du 19/12/2026)
// ---------------------------------------------------------------------------

/** Pierres élémentaires, lâchées par les monstres de leur élément. */
const ELEMENT_STONE: Partial<Record<string, ItemDefId>> = {
  water: "rime_stone",
  earth: "bedrock_stone",
  fire: "ember_stone",
  wind: "gale_stone",
};
const ELEMENT_STONES = new Set(Object.values(ELEMENT_STONE));

/**
 * Monstre existant dont un nouveau monstre reprend les composants : même région, race proche (Gauthier : « composants
 * de la région + âme », pour ne pas toucher aux recettes). Région 1 : Járnviðr et égouts, 2 : Hrímheiðr, 3 : Niðafjöll.
 */
function lootTemplate(zone: 1 | 2 | 3, race: string, element: string): MonsterTypeId {
  if (zone === 1) {
    if (race === "plant" || race === "formless") return "moss_wight";
    if (race === "insect") return "root_grub";
    return element === "earth" || element === "neutral" ? "rime_boar" : "iron_wolf";
  }
  if (zone === 2) {
    if (race === "plant" || race === "fish") return "myrljos";
    if (race === "insect") return "hrimkind";
    if (race === "brute" && element !== "earth") return "hrimkind";
    return "cairn_haugbui";
  }
  if (race === "demihuman" || race === "undead") return "fallen_dvergr";
  return race === "brute" && element === "earth" ? "cave_troll" : "abyss_wyrmling";
}

for (const [id, zone] of Object.entries(WORLD_LOOT_ZONE)) {
  const type = MONSTER_TYPES_BY_ID.get(id);
  if (!type) throw new Error(`monstre du monde inconnu : ${id}`);
  const template = lootTemplate(zone, type.race, type.element);
  const stone = ELEMENT_STONE[type.element];
  RO_LOOT_TABLES[id] = [
    ...(stone ? [{ item: stone, chance: STONE_CHANCE }] : []),
    ...RO_LOOT_TABLES[template]!.filter((e) => !(e.item && (ELEMENT_STONES.has(e.item) || e.item.startsWith("soul_")))).map((e) => ({ ...e })),
    { item: `soul_${id}`, chance: SOUL_CHANCE },
  ];
}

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
  root_grub: { zone: 1, kills: 840 },
  mani_hare: { zone: 1, kills: 960 },
  rime_boar: { zone: 1, kills: 500 },
  iron_wolf: { zone: 1, kills: 520 },
  myrljos: { zone: 2, kills: 430 },
  cairn_haugbui: { zone: 2, kills: 640 },
  hrimkind: { zone: 2, kills: 140 },
  fallen_dvergr: { zone: 3, kills: 480 },
  cave_troll: { zone: 3, kills: 190 },
  abyss_wyrmling: { zone: 3, kills: 210 },
};

/**
 * Temps de chasse moyen pour voir tomber une âme précise, ou un équipement à emplacements de la zone, sur n'importe
 * quel monstre ordinaire (Gauthier, 19/12/2026 : âmes et emplacements « horizontaux », même temps partout). Calé sur
 * le monstre le plus rapide à tuer, qui garde le 0,01 % de Ragnarok ; les monstres plus lents ont un taux relevé.
 */
const FASTEST_KILLS_PER_HOUR = Math.max(...Object.values(REFERENCE_KILLS_PER_HOUR).map((r) => r?.kills ?? 0));
export const SOUL_FARM_HOURS = 1 / (FASTEST_KILLS_PER_HOUR * SOUL_CHANCE);
export const SLOTTED_FARM_HOURS = 1 / (FASTEST_KILLS_PER_HOUR * SLOTTED_CHANCE);

/** Chance par victoire pour un temps de chasse moyen de `hours` sur ce monstre ; `fallback` s'il n'a pas de référence (boss). */
function chanceForHours(monster: MonsterTypeId, hours: number, fallback: number): number {
  const ref = REFERENCE_KILLS_PER_HOUR[monster];
  return ref ? Math.round(1e7 / (ref.kills * hours)) / 1e7 : fallback;
}

/** Taux réels : composants au taux de leur zone, âmes et emplacements à temps égal, hauts emplacements aux boss. */
const BASE_LOOT_TABLES: Record<MonsterTypeId, LootEntry[]> = Object.fromEntries(
  (Object.entries(RO_LOOT_TABLES) as Array<[MonsterTypeId, LootEntry[]]>).map(([monster, entries]) => {
    const ordinary = REFERENCE_KILLS_PER_HOUR[monster] !== undefined;
    const type = MONSTER_TYPES_BY_ID.get(monster);
    const bossKind = !type || type.mvp || type.escort;
    return [
      monster,
      entries.map((e): LootEntry => {
        const zone = e.item ? COMPONENT_ZONE[e.item] : undefined;
        if (zone) return { ...e, roChance: e.chance, chance: e.chance * COMPONENT_RATE_BY_ZONE[zone] };
        if (ordinary && e.item?.startsWith("soul_")) return { ...e, roChance: e.chance, chance: chanceForHours(monster, SOUL_FARM_HOURS, e.chance) };
        // Monstre pas encore mesuré au bot : taux de Ragnarok, mais pièces du haut réservées aux boss comme partout.
        if (!ordinary && !bossKind && e.slottedFromZone !== undefined) return { ...e, slottedMaxLevel: BOSS_ONLY_SLOTTED_MIN_LEVEL - 1 };
        if (ordinary && e.slottedFromZone !== undefined) {
          return {
            ...e,
            roChance: e.chance,
            chance: chanceForHours(monster, SLOTTED_FARM_HOURS, e.chance),
            slottedMaxLevel: BOSS_ONLY_SLOTTED_MIN_LEVEL - 1,
          };
        }
        return e;
      }),
    ];
  }),
) as Record<MonsterTypeId, LootEntry[]>;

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
 * Temps de chasse visé pour les composants d'un équipement fabriqué, selon son niveau requis (Gauthier, 19/12/2026) :
 * 10 min au niveau 1, 2 h au niveau 30, exponentiel entre les deux (×2 tous les ~8 niveaux ; niveau 10 ≈ 23 min,
 * niveau 20 ≈ 50 min) ; la même formule servira aux zones 31-99. Le prix Ragnarok ne fait que nuancer (`priceFactor`).
 * « Forger les affixes » demande les mêmes composants, donc le même temps (`affixCost`, equipment.ts).
 */
export const CRAFT_MINUTES_LEVEL_1 = 10;
export const CRAFT_MINUTES_LEVEL_30 = 120;

export function levelFarmMinutes(minLevel: number): number {
  return CRAFT_MINUTES_LEVEL_1 * (CRAFT_MINUTES_LEVEL_30 / CRAFT_MINUTES_LEVEL_1) ** ((Math.max(1, minLevel) - 1) / 29);
}

/** Écart de prix permis autour de la courbe du niveau : ±30 %. */
export const PRICE_SPREAD = 0.3;

/**
 * Nuance de prix : valeur de l'objet comparée à la médiane des équipements de son palier, racine quatrième,
 * bornée à 1 ± `PRICE_SPREAD` (une pièce 4 fois plus chère que la médiane ≈ +30 %).
 */
function priceFactor(def: EquipmentDef): number {
  const values = ITEMS.filter((d): d is EquipmentDef => d.kind === "equipment" && d.tier === def.tier)
    .map((d) => d.value)
    .sort((a, b) => a - b);
  const median = values[Math.floor(values.length / 2)] ?? def.value;
  const f = (Math.max(1, def.value) / Math.max(1, median)) ** (Math.log(1 + PRICE_SPREAD) / Math.log(4));
  return Math.min(1 + PRICE_SPREAD, Math.max(1 - PRICE_SPREAD, f));
}

export function craftFarmMinutes(def: EquipmentDef): number {
  return levelFarmMinutes(def.minLevel) * priceFactor(def);
}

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
