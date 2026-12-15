/**
 * Direction écran → direction monde, propre à la caméra isométrique du client.
 * La simulation elle-même (déplacement, collisions) vient de `shared/simulation.ts`.
 */
import type { Vec2 } from "../../../shared/protocol";
import { normalize } from "../../../shared/simulation";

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
