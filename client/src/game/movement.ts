/**
 * Déplacement et collisions, sans rendu.
 * Doit rester identique à la simulation du serveur pour que la prédiction soit juste.
 */
import type { Vec2, ZoneInfo } from "../../../shared/protocol";
import { ENTITY_RADIUS, PLAYER_SPEED } from "../config";

export type ZoneGrid = Pick<ZoneInfo, "width" | "height" | "tiles">;

/** Vrai si la tuile (tx, ty) est hors zone ou est un obstacle. */
export function isBlockedTile(zone: ZoneGrid, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= zone.width || ty >= zone.height) return true;
  return (zone.tiles[ty]?.[tx] ?? 1) !== 0;
}

/** Vrai si un disque (approché par son carré englobant) de centre `pos` touche un obstacle ou un bord. */
export function collides(zone: ZoneGrid, pos: Vec2, radius = ENTITY_RADIUS): boolean {
  const minX = Math.floor(pos.x - radius);
  const maxX = Math.floor(pos.x + radius - 1e-9);
  const minY = Math.floor(pos.y - radius);
  const maxY = Math.floor(pos.y + radius - 1e-9);
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (isBlockedTile(zone, tx, ty)) return true;
    }
  }
  return false;
}

/** Normalise un vecteur ; renvoie (0, 0) pour un vecteur nul. */
export function normalize(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-9) return { x: 0, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

/**
 * Avance d'un pas de `dt` secondes dans la direction `dir`.
 * Les axes sont résolus séparément pour glisser le long des murs.
 */
export function stepMovement(
  zone: ZoneGrid,
  pos: Vec2,
  dir: Vec2,
  dt: number,
  speed = PLAYER_SPEED,
  radius = ENTITY_RADIUS,
): Vec2 {
  const d = normalize(dir);
  if (d.x === 0 && d.y === 0) return { x: pos.x, y: pos.y };
  let { x, y } = pos;
  const nx = x + d.x * speed * dt;
  if (!collides(zone, { x: nx, y }, radius)) x = nx;
  const ny = y + d.y * speed * dt;
  if (!collides(zone, { x, y: ny }, radius)) y = ny;
  return { x, y };
}

/**
 * Convertit une direction écran (droite = +x, haut = +y) en direction monde,
 * pour la caméra isométrique du client (voir `render/renderer.ts`) :
 * haut de l'écran = (-1, -1) en monde, droite de l'écran = (+1, -1).
 */
export function screenToWorldDir(screen: Vec2): Vec2 {
  const s = Math.SQRT1_2;
  return normalize({
    x: screen.x * s - screen.y * s,
    y: -screen.x * s - screen.y * s,
  });
}
