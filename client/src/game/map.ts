/**
 * Conversions entre la carte de zone (vue de dessus, x vers la droite, y vers le bas) et le monde.
 */
import type { Vec2 } from "../../../shared/protocol";

export interface MapRect {
  /** Taille de la carte affichée, en pixels. */
  width: number;
  height: number;
}

export interface ZoneSize {
  width: number;
  height: number;
}

/** Échelle (pixels par tuile) pour faire tenir la zone dans `box` en gardant les proportions. */
export function fitScale(zone: ZoneSize, box: MapRect): number {
  return Math.min(box.width / zone.width, box.height / zone.height);
}

/** Point de la carte (pixels depuis le coin haut gauche) → position monde, bornée à la zone. */
export function mapToWorld(px: number, py: number, zone: ZoneSize, scale: number): Vec2 {
  return {
    x: Math.max(0, Math.min(zone.width, px / scale)),
    y: Math.max(0, Math.min(zone.height, py / scale)),
  };
}

export function worldToMap(pos: Vec2, scale: number): Vec2 {
  return { x: pos.x * scale, y: pos.y * scale };
}
