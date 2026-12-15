/**
 * Simulation de déplacement partagée par le client et le serveur.
 *
 * Fait partie du contrat : seule la session de pilotage la modifie.
 * Client (prédiction) et serveur (autorité) appellent la MÊME fonction,
 * pour que chaque écart de position soit une vraie correction et non un arrondi.
 *
 * Repère : une tuile (i, j) couvre [i, i+1] × [j, j+1] ; `pos` est le centre de l'entité.
 * Angles (`facing`) : radians dans le plan monde, 0 = +x, π/2 = +y.
 */

import { SERVER_TICK_HZ, type Vec2, type ZoneInfo } from "./protocol";

/** Durée d'un tick de simulation, en secondes. */
export const TICK_SECONDS = 1 / SERVER_TICK_HZ;
/** Vitesse de déplacement d'un joueur, en tuiles par seconde. */
export const PLAYER_SPEED = 4;
/** Demi-côté de la boîte de collision d'un joueur, en tuiles. */
export const PLAYER_RADIUS = 0.3;

export type ZoneGrid = Pick<ZoneInfo, "width" | "height" | "tiles">;

/** Vrai si la tuile (tx, ty) est hors zone ou est un obstacle. */
export function isBlockedTile(zone: ZoneGrid, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= zone.width || ty >= zone.height) return true;
  return (zone.tiles[ty]?.[tx] ?? 1) !== 0;
}

/** Vrai si la boîte carrée de centre `pos` touche un obstacle ou un bord. Les entités ne se bloquent pas entre elles. */
export function collides(zone: ZoneGrid, pos: Vec2, radius = PLAYER_RADIUS): boolean {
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
 * Avance d'un tick dans la direction `dir` (normalisée ici).
 * Les axes sont résolus séparément pour glisser le long des murs.
 */
export function stepMovement(
  zone: ZoneGrid,
  pos: Vec2,
  dir: Vec2,
  dt = TICK_SECONDS,
  speed = PLAYER_SPEED,
  radius = PLAYER_RADIUS,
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
