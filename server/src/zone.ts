/**
 * Zone d'exécution, construite à partir d'un plan textuel (`content/zones.ts`).
 *
 * Convention du contrat : 1 tuile = 1 unité, origine en haut à gauche,
 * `tiles[y][x]`, 0 = sol, 1 = obstacle. Le centre de la tuile (x, y) est (x + 0.5, y + 0.5).
 * Les collisions et le déplacement viennent de `shared/simulation.ts`.
 */

import type { MonsterTypeId, MonsterTypeInfo, Vec2, ZoneInfo } from "../../shared/protocol.ts";
import { MONSTER_TYPES_BY_ID } from "./content/monsters.ts";
import { DEFAULT_ZONE_ID, ZONES, type ZoneDef } from "./content/zones.ts";

export interface MonsterSpawn {
  type: MonsterTypeId;
  pos: Vec2;
}

export interface Zone {
  info: ZoneInfo;
  /** Point d'apparition des joueurs (centre d'une tuile de sol). */
  playerSpawn: Vec2;
  monsterSpawns: MonsterSpawn[];
}

/** Caractères de plan considérés comme obstacles. */
const OBSTACLES = new Set(["#", "T", "~"]);

/** Construit une zone à partir d'un plan textuel (utilisé aussi par les tests). */
export function zoneFromMap(
  id: string,
  name: string,
  map: string[],
  spawns: Record<string, MonsterTypeId> = {},
): Zone {
  const height = map.length;
  const width = map[0]?.length ?? 0;
  const tiles: number[][] = [];
  let playerSpawn: Vec2 | null = null;
  const monsterSpawns: MonsterSpawn[] = [];
  for (let y = 0; y < height; y++) {
    const row = map[y]!;
    if (row.length !== width) throw new Error(`zone ${id} : ligne ${y} de longueur ${row.length}, ${width} attendu`);
    const tileRow: number[] = [];
    for (let x = 0; x < width; x++) {
      const c = row[x]!;
      tileRow.push(OBSTACLES.has(c) ? 1 : 0);
      if (c === "P") playerSpawn = { x: x + 0.5, y: y + 0.5 };
      const type = spawns[c];
      if (type) {
        if (!MONSTER_TYPES_BY_ID.has(type)) throw new Error(`zone ${id} : type de monstre inconnu ${type}`);
        monsterSpawns.push({ type, pos: { x: x + 0.5, y: y + 0.5 } });
      }
    }
    tiles.push(tileRow);
  }
  if (!playerSpawn) throw new Error(`zone ${id} : aucun point d'apparition joueur (P)`);
  return { info: { id, name, width, height, tiles, monsterTypes: monsterTypesOf(monsterSpawns) }, playerSpawn, monsterSpawns };
}

/** Types de monstres présents dans la zone, dans l'ordre de leur premier point d'apparition. */
function monsterTypesOf(spawns: MonsterSpawn[]): MonsterTypeInfo[] {
  const out = new Map<MonsterTypeId, MonsterTypeInfo>();
  for (const { type } of spawns) {
    if (out.has(type)) continue;
    const def = MONSTER_TYPES_BY_ID.get(type)!;
    // Un type n'a qu'un niveau pour l'instant : minLevel = maxLevel.
    out.set(type, { id: def.id, name: def.name, minLevel: def.level, maxLevel: def.level });
  }
  return [...out.values()];
}

export function zoneFromDef(def: ZoneDef): Zone {
  return zoneFromMap(def.id, def.name, def.map, def.spawns);
}

/** Zone de départ du jeu. */
export function createDefaultZone(): Zone {
  return zoneFromDef(ZONES.find((z) => z.id === DEFAULT_ZONE_ID)!);
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
