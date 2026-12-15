/**
 * Clavier → direction de déplacement.
 * On lit `KeyboardEvent.code` (position physique) : ZQSD sur AZERTY = WASD sur QWERTY.
 * Une future entrée tactile (joystick virtuel) n'aura qu'à fournir une direction écran.
 */
import type { Vec2 } from "../../../shared/protocol";
import { screenToWorldDir } from "./direction";

const UP = new Set(["KeyW", "ArrowUp"]);
const DOWN = new Set(["KeyS", "ArrowDown"]);
const LEFT = new Set(["KeyA", "ArrowLeft"]);
const RIGHT = new Set(["KeyD", "ArrowRight"]);

export function isMovementCode(code: string): boolean {
  return UP.has(code) || DOWN.has(code) || LEFT.has(code) || RIGHT.has(code);
}

/** Direction écran (droite = +x, haut = +y) à partir des touches enfoncées. */
export function screenDirFromKeys(pressed: ReadonlySet<string>): Vec2 {
  const has = (set: Set<string>) => [...set].some((c) => pressed.has(c));
  return {
    x: (has(RIGHT) ? 1 : 0) - (has(LEFT) ? 1 : 0),
    y: (has(UP) ? 1 : 0) - (has(DOWN) ? 1 : 0),
  };
}

export class KeyboardInput {
  readonly pressed = new Set<string>();

  attach(target: Window): () => void {
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (isTyping(e) || !isMovementCode(e.code)) return;
      this.pressed.add(e.code);
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      this.pressed.delete(e.code);
    };
    const clear = () => this.pressed.clear();
    target.addEventListener("keydown", down);
    target.addEventListener("keyup", up);
    target.addEventListener("blur", clear);
    return () => {
      target.removeEventListener("keydown", down);
      target.removeEventListener("keyup", up);
      target.removeEventListener("blur", clear);
    };
  }

  /** Direction monde normalisée (ou nulle) voulue par le joueur. */
  worldDir(): Vec2 {
    return screenToWorldDir(screenDirFromKeys(this.pressed));
  }
}
