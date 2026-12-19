/**
 * Zone d'exécution, construite à partir d'un plan textuel (`content/zones.ts`).
 *
 * Convention du contrat : 1 tuile = 1 unité, origine en haut à gauche,
 * `tiles[y][x]`, 0 = sol, autre valeur = obstacle (`TILE` : 1 rocher, 2 arbre, 3 eau). Le centre de la tuile (x, y) est (x + 0.5, y + 0.5).
 * Les collisions et le déplacement viennent de `shared/simulation.ts`.
 */

import type { MonsterTypeId, MonsterTypeInfo, NpcRole, Vec2, ZoneId, ZoneInfo } from "../../shared/protocol.ts";
import { TILE } from "../../shared/protocol.ts";
import { huntInfo } from "./content/hunts.ts";
import { MONSTER_TYPES_BY_ID } from "./content/monsters.ts";
import { DEFAULT_ZONE_ID, ZONES, type ZoneDef } from "./content/zones.ts";

export interface MonsterSpawn {
  type: MonsterTypeId;
  pos: Vec2;
}

/** Destination d'une porte : zone cible et identifiant de la porte d'arrivée. */
export interface GateLink {
  to: ZoneId;
  arrival: string;
}

/** Porte vers une autre zone : un groupe de tuiles de sol marquées par le même chiffre. */
export interface Gate extends GateLink {
  id: string;
  /** Tuiles de la porte (coordonnées entières). */
  tiles: Array<{ x: number; y: number }>;
  /** Centre de la porte (pour l'afficher). */
  center: Vec2;
  /** Point d'arrivée de qui entre par l'autre côté : tuile de sol voisine, hors porte. */
  landing: Vec2;
  /** Nom de la zone cible (rempli par `checkGateLinks`), affiché sur la porte. */
  toName?: string;
}

/** PNJ immobile d'une zone. */
export interface Npc {
  id: string;
  name: string;
  role: NpcRole;
  pos: Vec2;
}

export interface Zone {
  info: ZoneInfo;
  npcs: Npc[];
  /** Point d'apparition des joueurs (centre d'une tuile de sol). */
  playerSpawn: Vec2;
  monsterSpawns: MonsterSpawn[];
  gates: Gate[];
  /** Boss de zone façon MVP (contrat 2.13), qui apparaît en un point au hasard ; `null` = aucun. */
  boss: MonsterTypeId | null;
}

/** Caractères de plan considérés comme obstacles. */
/** Caractère du plan -> valeur de tuile d'obstacle. */
const OBSTACLE_TILES: Record<string, number> = { "#": TILE.rock, T: TILE.tree, "~": TILE.water };
const OBSTACLES = new Set(Object.keys(OBSTACLE_TILES));

/** Construit une zone à partir d'un plan textuel (utilisé aussi par les tests). */
export function zoneFromMap(
  id: string,
  name: string,
  map: string[],
  spawns: Record<string, MonsterTypeId> = {},
  links: Record<string, GateLink> = {},
  npcDefs: Record<string, { name: string; role: NpcRole }> = {},
  boss: MonsterTypeId | null = null,
): Zone {
  const height = map.length;
  const width = map[0]?.length ?? 0;
  const tiles: number[][] = [];
  let playerSpawn: Vec2 | null = null;
  const monsterSpawns: MonsterSpawn[] = [];
  const gateTiles = new Map<string, Array<{ x: number; y: number }>>();
  const npcs: Npc[] = [];
  for (let y = 0; y < height; y++) {
    const row = map[y]!;
    if (row.length !== width) throw new Error(`zone ${id} : ligne ${y} de longueur ${row.length}, ${width} attendu`);
    const tileRow: number[] = [];
    for (let x = 0; x < width; x++) {
      const c = row[x]!;
      tileRow.push(OBSTACLE_TILES[c] ?? TILE.floor);
      if (c === "P") playerSpawn = { x: x + 0.5, y: y + 0.5 };
      if (/[1-9]/.test(c)) {
        if (!links[c]) throw new Error(`zone ${id} : porte ${c} sans destination`);
        gateTiles.set(c, [...(gateTiles.get(c) ?? []), { x, y }]);
      }
      const npc = npcDefs[c];
      if (npc) npcs.push({ id: `npc${npcs.length + 1}`, name: npc.name, role: npc.role, pos: { x: x + 0.5, y: y + 0.5 } });
      else if (/[A-Z]/.test(c) && c !== "P" && !OBSTACLES.has(c)) throw new Error(`zone ${id} : PNJ ${c} sans définition`);
      const type = spawns[c];
      if (type) {
        if (!MONSTER_TYPES_BY_ID.has(type)) throw new Error(`zone ${id} : type de monstre inconnu ${type}`);
        monsterSpawns.push({ type, pos: { x: x + 0.5, y: y + 0.5 } });
      }
    }
    tiles.push(tileRow);
  }
  if (!playerSpawn) throw new Error(`zone ${id} : aucun point d'apparition joueur (P)`);
  const gates: Gate[] = [];
  for (const [gateId, link] of Object.entries(links)) {
    const gt = gateTiles.get(gateId);
    if (!gt) throw new Error(`zone ${id} : porte ${gateId} absente du plan`);
    gates.push({ id: gateId, ...link, tiles: gt, center: centerOf(gt), landing: landingOf(gt, tiles, gateTiles) });
  }
  if (boss && !MONSTER_TYPES_BY_ID.get(boss)?.mvp) throw new Error(`zone ${id} : boss inconnu ${boss}`);
  // Boss et serviteurs figurent parmi les types de la zone, après les autres.
  const bossTypes = boss ? [boss, MONSTER_TYPES_BY_ID.get(boss)!.escortType].filter((t): t is MonsterTypeId => !!t) : [];
  // Serviteurs des rares (appelés au combat) : connus du client comme ceux du boss.
  const rareEscorts = monsterSpawns.map((s) => MONSTER_TYPES_BY_ID.get(s.type)!.escortType).filter((t): t is MonsterTypeId => !!t);
  const monsterTypes = monsterTypesOf([...monsterSpawns.map((s) => s.type), ...bossTypes, ...rareEscorts]);
  return { info: { id, name, width, height, tiles, monsterTypes, bosses: [] }, npcs, playerSpawn, monsterSpawns, gates, boss };
}

function centerOf(tiles: Array<{ x: number; y: number }>): Vec2 {
  const x = tiles.reduce((s, t) => s + t.x, 0) / tiles.length + 0.5;
  const y = tiles.reduce((s, t) => s + t.y, 0) / tiles.length + 0.5;
  return { x, y };
}

/** Première tuile de sol voisine de la porte (4 directions), qui n'est pas elle-même une porte. */
function landingOf(gate: Array<{ x: number; y: number }>, tiles: number[][], gateTiles: Map<string, Array<{ x: number; y: number }>>): Vec2 {
  const isGate = (x: number, y: number) => [...gateTiles.values()].some((g) => g.some((t) => t.x === x && t.y === y));
  for (const t of gate) {
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      const x = t.x + dx;
      const y = t.y + dy;
      if (tiles[y]?.[x] === 0 && !isGate(x, y)) return { x: x + 0.5, y: y + 0.5 };
    }
  }
  throw new Error("porte sans tuile de sol voisine");
}

/** Porte dont une tuile contient la position, s'il y en a une. */
export function gateAt(zone: Zone, pos: Vec2): Gate | undefined {
  const x = Math.floor(pos.x);
  const y = Math.floor(pos.y);
  return zone.gates.find((g) => g.tiles.some((t) => t.x === x && t.y === y));
}

/** Types de monstres présents dans la zone, dans l'ordre de leur premier point d'apparition. */
function monsterTypesOf(types: MonsterTypeId[]): MonsterTypeInfo[] {
  const out = new Map<MonsterTypeId, MonsterTypeInfo>();
  for (const type of types) {
    if (out.has(type)) continue;
    const def = MONSTER_TYPES_BY_ID.get(type)!;
    // Un type n'a qu'un niveau pour l'instant : minLevel = maxLevel.
    out.set(type, {
      id: def.id,
      name: def.name,
      minLevel: def.level,
      maxLevel: def.level,
      level: def.level,
      element: def.element,
      elementLevel: def.elementLevel,
      race: def.race,
      size: def.size,
      aggressive: def.ai.aggressive,
      assist: def.ai.assist,
      immobile: def.ai.immobile,
      boss: def.boss,
      mvp: def.mvp,
      escort: def.escort,
      hunt: huntInfo(def.id),
    });
  }
  return [...out.values()];
}

export function zoneFromDef(def: ZoneDef): Zone {
  return zoneFromMap(def.id, def.name, def.map, def.spawns, def.gates, def.npcs, def.boss ?? null);
}

/** Zone de départ du jeu. */
export function createDefaultZone(): Zone {
  return zoneFromDef(ZONES.find((z) => z.id === DEFAULT_ZONE_ID)!);
}

/** Toutes les zones du jeu, la zone de départ en premier. Vérifie que chaque porte a sa porte d'arrivée. */
export function createAllZones(): Zone[] {
  const zones = [...ZONES].sort((a, b) => Number(b.id === DEFAULT_ZONE_ID) - Number(a.id === DEFAULT_ZONE_ID)).map(zoneFromDef);
  checkGateLinks(zones);
  return zones;
}

export function checkGateLinks(zones: Zone[]): void {
  for (const z of zones) {
    for (const g of z.gates) {
      const target = zones.find((t) => t.info.id === g.to);
      if (!target) throw new Error(`zone ${z.info.id} : porte ${g.id} vers une zone inconnue ${g.to}`);
      if (!target.gates.some((t) => t.id === g.arrival)) throw new Error(`zone ${z.info.id} : porte ${g.id} vers ${g.to}, porte d'arrivée ${g.arrival} absente`);
      g.toName = target.info.name;
    }
  }
}

/**
 * Itinéraire entre zones par les portes du contenu (`content/zones.ts`) : identifiant de la porte de
 * `from` à prendre pour rejoindre `to` par le plus court chemin (en nombre de portes), `null` si
 * l'on y est déjà ou si `to` est inaccessible.
 */
export function gateToward(from: ZoneId, to: ZoneId, defs: readonly ZoneDef[] = ZONES): string | null {
  if (from === to) return null;
  const firstGate = new Map<ZoneId, string>([[from, ""]]);
  const queue: ZoneId[] = [from];
  while (queue.length > 0) {
    const z = queue.shift()!;
    for (const [gateId, link] of Object.entries(defs.find((d) => d.id === z)?.gates ?? {})) {
      if (firstGate.has(link.to)) continue;
      firstGate.set(link.to, z === from ? gateId : firstGate.get(z)!);
      if (link.to === to) return firstGate.get(to)!;
      queue.push(link.to);
    }
  }
  return null;
}

/** Zone où apparaît un type de monstre (la première du contenu), `null` s'il n'apparaît nulle part. */
export function monsterZone(type: MonsterTypeId, defs: readonly ZoneDef[] = ZONES): ZoneId | null {
  return defs.find((d) => Object.values(d.spawns).includes(type))?.id ?? null;
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
