/**
 * Zone de test et collisions contre les tuiles.
 *
 * Convention du contrat : 1 tuile = 1 unité, origine en haut à gauche,
 * `tiles[y][x]`, 0 = sol, 1 = obstacle. Le centre de la tuile (x, y) est (x + 0.5, y + 0.5).
 */

import type { Vec2, ZoneInfo } from "../../shared/protocol.ts";

export interface Zone {
  info: ZoneInfo;
  /** Point d'apparition des joueurs (centre d'une tuile de sol). */
  playerSpawn: Vec2;
  /** Points d'apparition des monstres. */
  monsterSpawns: Vec2[];
}

/**
 * Plan de la zone de test, lisible à l'œil :
 * `#` obstacle, `.` sol, `P` apparition joueur, `M` apparition monstre.
 */
const TEST_ZONE_MAP = [
  "##############################",
  "#............................#",
  "#..P.........................#",
  "#..........#####.............#",
  "#..........#...........M.....#",
  "#..........#.................#",
  "#....M.....#......###........#",
  "#.................###........#",
  "#............................#",
  "#######.......M..........#####",
  "#............................#",
  "#..........M.......#.........#",
  "#..................#.....M...#",
  "#....####..........#.........#",
  "#....#.............#.........#",
  "#....#.......M...............#",
  "#............................#",
  "#........#########...........#",
  "#...............M............#",
  "##############################",
];

/** Construit une zone à partir d'un plan textuel (utilisé aussi par les tests). */
export function zoneFromMap(id: string, name: string, map: string[]): Zone {
  const height = map.length;
  const width = map[0]?.length ?? 0;
  const tiles: number[][] = [];
  let playerSpawn: Vec2 | null = null;
  const monsterSpawns: Vec2[] = [];
  for (let y = 0; y < height; y++) {
    const row = map[y]!;
    if (row.length !== width) throw new Error(`zone ${id} : ligne ${y} de longueur ${row.length}, ${width} attendu`);
    const tileRow: number[] = [];
    for (let x = 0; x < width; x++) {
      const c = row[x];
      tileRow.push(c === "#" ? 1 : 0);
      if (c === "P") playerSpawn = { x: x + 0.5, y: y + 0.5 };
      if (c === "M") monsterSpawns.push({ x: x + 0.5, y: y + 0.5 });
    }
    tiles.push(tileRow);
  }
  if (!playerSpawn) throw new Error(`zone ${id} : aucun point d'apparition joueur (P)`);
  return { info: { id, name, width, height, tiles }, playerSpawn, monsterSpawns };
}

export function createTestZone(): Zone {
  return zoneFromMap("test", "Zone d'essai", TEST_ZONE_MAP);
}

/** Une tuile est bloquante si c'est un obstacle ou si elle est hors de la grille. */
export function isBlockedTile(zone: ZoneInfo, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= zone.width || ty >= zone.height) return true;
  return zone.tiles[ty]![tx] !== 0;
}

/** Vrai si la boîte carrée de demi-largeur `r` centrée en `pos` touche une tuile bloquante. */
export function boxCollides(zone: ZoneInfo, pos: Vec2, r: number): boolean {
  // Petite marge pour qu'une boîte collée à un mur ne soit pas considérée « dedans ».
  const eps = 1e-6;
  const x0 = Math.floor(pos.x - r + eps);
  const x1 = Math.floor(pos.x + r - eps);
  const y0 = Math.floor(pos.y - r + eps);
  const y1 = Math.floor(pos.y + r - eps);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (isBlockedTile(zone, tx, ty)) return true;
    }
  }
  return false;
}

/**
 * Déplace une boîte de `delta`, axe par axe, en s'arrêtant contre les tuiles bloquantes.
 * Le glissement le long d'un mur est donc naturel (un axe bloqué n'empêche pas l'autre).
 * Suppose |delta| < 1 tuile par appel (garanti par vitesse × pas de simulation).
 */
export function moveWithCollisions(zone: ZoneInfo, pos: Vec2, delta: Vec2, r: number): Vec2 {
  let x = pos.x;
  let y = pos.y;

  if (delta.x !== 0) {
    const nx = x + delta.x;
    if (!boxCollides(zone, { x: nx, y }, r)) {
      x = nx;
    } else if (delta.x > 0) {
      // Se coller au bord gauche de la tuile bloquante.
      x = Math.max(x, Math.floor(nx + r) - r);
    } else {
      x = Math.min(x, Math.floor(nx - r) + 1 + r);
    }
  }

  if (delta.y !== 0) {
    const ny = y + delta.y;
    if (!boxCollides(zone, { x, y: ny }, r)) {
      y = ny;
    } else if (delta.y > 0) {
      y = Math.max(y, Math.floor(ny + r) - r);
    } else {
      y = Math.min(y, Math.floor(ny - r) + 1 + r);
    }
  }

  return { x, y };
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
