import { describe, expect, it } from "vitest";
import { collides, screenToWorldDir, stepMovement } from "../src/game/movement";
import { PLAYER_SPEED } from "../src/config";
import { openZone } from "./helpers";

describe("déplacement", () => {
  const zone = openZone(10, 10, [[5, 5]]);

  it("avance à la vitesse prévue", () => {
    const p = stepMovement(zone, { x: 2.5, y: 2.5 }, { x: 1, y: 0 }, 0.5);
    expect(p.x).toBeCloseTo(2.5 + PLAYER_SPEED * 0.5);
    expect(p.y).toBe(2.5);
  });

  it("normalise la direction", () => {
    const p = stepMovement(zone, { x: 2.5, y: 2.5 }, { x: 3, y: 4 }, 0.1);
    expect(Math.hypot(p.x - 2.5, p.y - 2.5)).toBeCloseTo(PLAYER_SPEED * 0.1);
  });

  it("ne traverse pas un obstacle et glisse le long", () => {
    // Juste à gauche de la tuile (5, 5), on pousse vers la droite et le bas.
    const start = { x: 4.6, y: 5.5 };
    const p = stepMovement(zone, start, { x: 1, y: 1 }, 0.05);
    expect(p.x).toBe(start.x); // bloqué en x
    expect(p.y).toBeGreaterThan(start.y); // glisse en y
  });

  it("reste dans la zone", () => {
    expect(collides(zone, { x: 0.5, y: 3 })).toBe(true);
    const p = stepMovement(zone, { x: 1.35, y: 3 }, { x: -1, y: 0 }, 1);
    expect(p.x).toBe(1.35);
  });

  it("direction nulle : immobile", () => {
    expect(stepMovement(zone, { x: 3, y: 3 }, { x: 0, y: 0 }, 1)).toEqual({ x: 3, y: 3 });
  });
});

describe("direction écran → monde (isométrique)", () => {
  it("haut de l'écran = (-1, -1) normalisé", () => {
    const d = screenToWorldDir({ x: 0, y: 1 });
    expect(d.x).toBeCloseTo(-Math.SQRT1_2);
    expect(d.y).toBeCloseTo(-Math.SQRT1_2);
  });
  it("droite de l'écran = (1, -1) normalisé", () => {
    const d = screenToWorldDir({ x: 1, y: 0 });
    expect(d.x).toBeCloseTo(Math.SQRT1_2);
    expect(d.y).toBeCloseTo(-Math.SQRT1_2);
  });
  it("diagonale écran normalisée, aucune touche = nul", () => {
    const d = screenToWorldDir({ x: 1, y: 1 });
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
    expect(screenToWorldDir({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});
