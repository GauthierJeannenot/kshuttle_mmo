/**
 * Types de monstres. Tous passifs : ils ne ripostent que si on les frappe.
 * Ajouter un type = ajouter une entrée ici, une table de butin (`loot.ts`) et des
 * points d'apparition dans une zone.
 */

import type { MonsterTypeId } from "../../../shared/protocol.ts";
import { computeMonsterStats, type Attributes, type MonsterStats } from "../combat/stats.ts";

/**
 * PV et attaque recalés sur des monstres de Ragnarok de même niveau, en attendant le lot monstres
 * (contrat 2.8) qui donnera à chacun son modèle complet.
 */
export interface MonsterType {
  id: MonsterTypeId;
  name: string;
  level: number;
  maxHp: number;
  /** Dégâts d'une frappe, avant la défense du joueur. */
  attack: number;
  defense: number;
  /** XP de base donnée au joueur qui l'a attribué (avant l'écart de niveau). */
  xp: number;
  /** Vitesse en tuiles par seconde. */
  speed: number;
  /** Portée de frappe, entre centres, en tuiles. */
  attackRange: number;
  /** Temps entre deux frappes, en secondes. */
  attackCooldown: number;
  /** Délai de réapparition après la mort, en secondes. */
  respawnDelay: number;
  /**
   * Stats de combat façon Ragnarok (le lot monstres les renseignera d'après leurs modèles) ;
   * absentes, elles se déduisent du niveau, de `attack` et de `defense` (voir `monsterStats`).
   */
  atkMin?: number;
  atkMax?: number;
  /** DEF et MDEF dures, en %. */
  def?: number;
  mdef?: number;
  attributes?: Attributes;
}

export const MONSTER_TYPES: MonsterType[] = [
  {
    // Petit esprit de la forêt fait de mousse et de rosée, qui veille sur les racines.
    id: "moss_wight",
    name: "Vættelin des mousses",
    level: 2,
    maxHp: 60,
    attack: 9,
    defense: 1,
    xp: 16,
    speed: 1.4,
    attackRange: 1.2,
    attackCooldown: 1.6,
    respawnDelay: 10,
  },
  {
    // Sanglier au pelage pris dans le givre, rôdeur des clairières froides.
    id: "rime_boar",
    name: "Grisgivre",
    level: 5,
    maxHp: 130,
    attack: 15,
    defense: 4,
    xp: 42,
    speed: 1.8,
    attackRange: 1.3,
    attackCooldown: 1.6,
    respawnDelay: 12,
  },
  {
    // Louve au poil de fer, descendante des meutes du Bois de Fer.
    id: "iron_wolf",
    name: "Louve de Járnviðr",
    level: 8,
    maxHp: 200,
    attack: 24,
    defense: 7,
    xp: 95,
    speed: 2.2,
    attackRange: 1.3,
    attackCooldown: 1.4,
    respawnDelay: 14,
  },

  // --- Hrímheiðr, la Lande de givre (niveaux 10 à 20) ---------------------
  {
    // Feu-follet des tourbières gelées : fragile, il frappe de loin d'un éclat de froid.
    id: "myrljos",
    name: "Mýrljós",
    level: 12,
    maxHp: 300,
    attack: 35,
    defense: 8,
    xp: 95,
    speed: 1.6,
    attackRange: 4,
    attackCooldown: 1.8,
    respawnDelay: 12,
  },
  {
    // Mort qui garde son tertre de pierres : lent et très résistant.
    id: "cairn_haugbui",
    name: "Haugbúi du cairn",
    level: 15,
    maxHp: 600,
    attack: 45,
    defense: 16,
    xp: 165,
    speed: 1.2,
    attackRange: 1.4,
    attackCooldown: 2.1,
    respawnDelay: 14,
  },
  {
    // Enfant du givre né des vents de la lande : rapide et brutal.
    id: "hrimkind",
    name: "Hrímkind",
    level: 18,
    maxHp: 650,
    attack: 60,
    defense: 14,
    xp: 225,
    speed: 2.4,
    attackRange: 1.3,
    attackCooldown: 1.3,
    respawnDelay: 14,
  },

  // --- Niðafjöll, les Monts sombres (niveaux 20 à 30) ---------------------
  {
    // Nain chassé des forges, armuré de fer noir.
    id: "fallen_dvergr",
    name: "Dvergr déchu",
    level: 22,
    maxHp: 1000,
    attack: 80,
    defense: 24,
    xp: 180,
    speed: 1.6,
    attackRange: 1.3,
    attackCooldown: 1.5,
    respawnDelay: 14,
  },
  {
    // Troll des cavernes : une montagne de PV, des coups lents qui font mal.
    id: "cave_troll",
    name: "Troll des cavernes",
    level: 25,
    maxHp: 1600,
    attack: 100,
    defense: 20,
    xp: 250,
    speed: 1.3,
    attackRange: 1.6,
    attackCooldown: 2.4,
    respawnDelay: 16,
  },
  {
    // Jeune dragon des profondeurs : il crache un souffle brûlant à quelques pas.
    id: "abyss_wyrmling",
    name: "Wyrmeau des abîmes",
    level: 28,
    maxHp: 1400,
    attack: 95,
    defense: 26,
    xp: 320,
    speed: 1.9,
    attackRange: 3,
    attackCooldown: 1.8,
    respawnDelay: 18,
  },
];

export const MONSTER_TYPES_BY_ID: ReadonlyMap<MonsterTypeId, MonsterType> = new Map(
  MONSTER_TYPES.map((m) => [m.id, m]),
);

const STATS_CACHE = new Map<MonsterTypeId, MonsterStats>();

/**
 * Stats de combat d'un type de monstre. Transition jusqu'au lot monstres : ATK ±10 % autour de
 * `attack`, DEF douce = `defense` (VIT), DEX = niveau, AGI = niveau / 2, INT = niveau / 2, pas de DEF dure.
 */
export function monsterStats(type: MonsterType): MonsterStats {
  const cached = STATS_CACHE.get(type.id);
  if (cached) return cached;
  const l = type.level;
  const attributes: Attributes = type.attributes ?? {
    str: l,
    agi: Math.floor(l / 2),
    vit: type.defense,
    int: Math.floor(l / 2),
    dex: l,
    luk: Math.floor(l / 3),
  };
  const stats = computeMonsterStats({
    level: l,
    atkMin: type.atkMin ?? Math.round(type.attack * 0.9),
    atkMax: type.atkMax ?? Math.round(type.attack * 1.1),
    def: type.def ?? 0,
    mdef: type.mdef ?? 0,
    attributes,
  });
  STATS_CACHE.set(type.id, stats);
  return stats;
}
