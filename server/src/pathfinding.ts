/**
 * Recherche de chemin A* sur la grille de tuiles.
 *
 * - 8 directions ; une diagonale n'est permise que si les deux tuiles orthogonales
 *   qu'elle longe sont libres (pas de coin coupé : la boîte du joueur passe toujours).
 * - Le chemin renvoyé est une suite de points (centres de tuiles, puis le point visé),
 *   lissé : on saute les points intermédiaires quand la ligne droite est libre.
 * - Les points se suivent avec `stepMovement` de `shared/simulation.ts`.
 */

import type { Vec2 } from "../../shared/protocol.ts";
import { collides, isBlockedTile, PLAYER_RADIUS, type ZoneGrid } from "../../shared/simulation.ts";
import { config } from "./config.ts";

const SQRT2 = Math.SQRT2;
const NEIGHBORS: Array<[number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

/** Tas binaire minimal sur la priorité `f`. */
class MinHeap {
  private readonly items: Array<{ node: number; f: number }> = [];
  get size(): number {
    return this.items.length;
  }
  push(node: number, f: number): void {
    const a = this.items;
    a.push({ node, f });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]!.f <= a[i]!.f) break;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }
  pop(): number {
    const a = this.items;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l]!.f < a[m]!.f) m = l;
        if (r < a.length && a[r]!.f < a[m]!.f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top.node;
  }
}

/** Distance octile (heuristique admissible pour 8 directions). */
function octile(ax: number, ay: number, bx: number, by: number): number {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
}

/**
 * Chemin de tuile à tuile. Renvoie la liste des tuiles de `from` (exclue) à `to` (incluse),
 * `[]` si `from === to`, ou `null` si `to` est bloquée ou inaccessible.
 */
export function findTilePath(
  zone: ZoneGrid,
  from: { x: number; y: number },
  to: { x: number; y: number },
  maxExpanded: number = config.pathfinding.maxExpanded,
): Array<{ x: number; y: number }> | null {
  if (isBlockedTile(zone, to.x, to.y)) return null;
  if (from.x === to.x && from.y === to.y) return [];
  const w = zone.width;
  const start = from.y * w + from.x;
  const goal = to.y * w + to.x;
  const g = new Map<number, number>([[start, 0]]);
  const parent = new Map<number, number>();
  const closed = new Set<number>();
  const open = new MinHeap();
  open.push(start, octile(from.x, from.y, to.x, to.y));
  let expanded = 0;

  while (open.size > 0) {
    const cur = open.pop();
    if (cur === goal) {
      const out: Array<{ x: number; y: number }> = [];
      let n = cur;
      while (n !== start) {
        out.push({ x: n % w, y: Math.floor(n / w) });
        n = parent.get(n)!;
      }
      return out.reverse();
    }
    if (closed.has(cur)) continue;
    closed.add(cur);
    if (++expanded > maxExpanded) return null;
    const cx = cur % w;
    const cy = Math.floor(cur / w);
    const gc = g.get(cur)!;
    for (const [dx, dy, cost] of NEIGHBORS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (isBlockedTile(zone, nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (isBlockedTile(zone, cx + dx, cy) || isBlockedTile(zone, cx, cy + dy))) continue;
      const n = ny * w + nx;
      if (closed.has(n)) continue;
      const ng = gc + cost;
      if (ng < (g.get(n) ?? Infinity)) {
        g.set(n, ng);
        parent.set(n, cur);
        open.push(n, ng + octile(nx, ny, to.x, to.y));
      }
    }
  }
  return null;
}

/** Vrai si une boîte de demi-côté `radius` peut aller en ligne droite de `a` à `b` sans toucher d'obstacle. */
export function segmentClear(zone: ZoneGrid, a: Vec2, b: Vec2, radius = PLAYER_RADIUS): boolean {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.ceil(len / 0.1));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (collides(zone, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, radius)) return false;
  }
  return true;
}

/**
 * Chemin de la position `from` au point `to` : liste de points à rejoindre dans l'ordre
 * (le dernier est `to`, ou le centre de sa tuile si `to` est trop près d'un obstacle).
 * `null` si le point est inaccessible.
 */
export function findPath(zone: ZoneGrid, from: Vec2, to: Vec2, radius = PLAYER_RADIUS): Vec2[] | null {
  const ft = { x: Math.floor(from.x), y: Math.floor(from.y) };
  const tt = { x: Math.floor(to.x), y: Math.floor(to.y) };
  const tiles = findTilePath(zone, ft, tt);
  if (!tiles) return null;
  const points: Vec2[] = tiles.map((t) => ({ x: t.x + 0.5, y: t.y + 0.5 }));
  const end = collides(zone, to, radius) ? { x: tt.x + 0.5, y: tt.y + 0.5 } : { x: to.x, y: to.y };
  if (points.length > 0) points[points.length - 1] = end;
  else points.push(end);
  return smoothPath(zone, from, points, radius);
}

/** Lissage : depuis chaque point, saute au point le plus lointain visible en ligne droite. */
export function smoothPath(zone: ZoneGrid, from: Vec2, points: Vec2[], radius = PLAYER_RADIUS): Vec2[] {
  const out: Vec2[] = [];
  let anchor = from;
  let i = 0;
  while (i < points.length) {
    let j = points.length - 1;
    while (j > i && !segmentClear(zone, anchor, points[j]!, radius)) j--;
    out.push(points[j]!);
    anchor = points[j]!;
    i = j + 1;
  }
  return out;
}
