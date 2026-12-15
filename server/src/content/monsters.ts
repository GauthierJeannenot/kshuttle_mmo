/**
 * Types de monstres. Tous passifs : ils ne ripostent que si on les frappe.
 * Ajouter un type = ajouter une entrée ici, une table de butin (`loot.ts`) et des
 * points d'apparition dans une zone.
 */

import type { MonsterTypeId } from "../../../shared/protocol.ts";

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
}

export const MONSTER_TYPES: MonsterType[] = [
  {
    // Petit esprit de la forêt fait de mousse et de rosée, qui veille sur les racines.
    id: "moss_wight",
    name: "Vættelin des mousses",
    level: 2,
    maxHp: 85,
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
    maxHp: 210,
    attack: 17,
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
    maxHp: 360,
    attack: 27,
    defense: 7,
    xp: 95,
    speed: 2.2,
    attackRange: 1.3,
    attackCooldown: 1.4,
    respawnDelay: 14,
  },
];

export const MONSTER_TYPES_BY_ID: ReadonlyMap<MonsterTypeId, MonsterType> = new Map(
  MONSTER_TYPES.map((m) => [m.id, m]),
);
