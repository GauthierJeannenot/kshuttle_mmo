import { describe, expect, it } from "vitest";
import { TILE } from "../../shared/protocol";
import { DECOR_THEMES, planDecor, tileKind, wallRotation } from "../src/render/decor";
import { openZone } from "./helpers";

describe("décor de zone", () => {
  it("lit la nature des tuiles (contrat 2.13), valeur inconnue = rocher", () => {
    const zone = openZone(6, 6);
    zone.tiles[2]![2] = TILE.tree;
    zone.tiles[2]![3] = TILE.water;
    zone.tiles[2]![4] = 9;
    expect(tileKind(zone, 1, 1)).toBe("floor");
    expect(tileKind(zone, 0, 0)).toBe("rock");
    expect(tileKind(zone, 2, 2)).toBe("tree");
    expect(tileKind(zone, 3, 2)).toBe("water");
    expect(tileKind(zone, 4, 2)).toBe("rock");
  });

  it("pose un obstacle par tuile infranchissable sauf l'eau, et rien de bloquant au sol", () => {
    const zone = { ...openZone(12, 10), id: "jarnvidr" };
    zone.tiles[4]![4] = TILE.tree;
    zone.tiles[5]![5] = TILE.water;
    const plan = planDecor(zone);
    const blocking = plan.filter((p) => p.blocking);
    const obstacles = zone.tiles.flat().filter((v) => v !== 0 && v !== TILE.water).length;
    expect(blocking).toHaveLength(obstacles);
    const tree = blocking.find((p) => Math.floor(p.x) === 4 && Math.floor(p.y) === 4)!;
    expect(DECOR_THEMES.jarnvidr!.obstacles.tree).toContain(tree.model);
    expect(plan.some((p) => Math.floor(p.x) === 5 && Math.floor(p.y) === 5)).toBe(false);
    for (const p of plan.filter((q) => !q.blocking)) expect(zone.tiles[Math.floor(p.y)]![Math.floor(p.x)]).toBe(0);
  });

  it("est déterministe : même zone, même décor", () => {
    const zone = { ...openZone(15, 15), id: "hrimheidr" };
    expect(planDecor(zone)).toEqual(planDecor(zone));
  });

  it("aligne les murs de la ville sur leur direction", () => {
    const zone = { ...openZone(8, 8), id: "town" };
    expect(wallRotation(zone, 3, 0)).toBe(0);
    expect(wallRotation(zone, 0, 3)).toBe(Math.PI / 2);
  });
});
