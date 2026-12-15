import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { boxCollides, createTestZone, moveWithCollisions, zoneFromMap } from "../src/zone.ts";

// Petite zone : un mur vertical en x = 3 sur les lignes 1 à 3.
const zone = zoneFromMap("t", "Test", [
  "#######",
  "#P.#..#",
  "#..#..#",
  "#..#..#",
  "#.....#",
  "#######",
]);
const r = 0.3;

describe("zone et collisions", () => {
  it("la zone de test est rectangulaire, close et a des points d'apparition libres", () => {
    const z = createTestZone();
    assert.equal(z.info.tiles.length, z.info.height);
    for (const row of z.info.tiles) assert.equal(row.length, z.info.width);
    assert.ok(!boxCollides(z.info, z.playerSpawn, r));
    assert.ok(z.monsterSpawns.length > 0);
    for (const s of z.monsterSpawns) assert.ok(!boxCollides(z.info, s, 0.35));
  });

  it("se déplace librement sur le sol", () => {
    const p = moveWithCollisions(zone.info, { x: 1.5, y: 1.5 }, { x: 0.2, y: 0.1 }, r);
    assert.ok(Math.abs(p.x - 1.7) < 1e-9 && Math.abs(p.y - 1.6) < 1e-9);
  });

  it("s'arrête contre un mur, collé à son bord", () => {
    let pos = { x: 2.5, y: 2.5 };
    for (let i = 0; i < 20; i++) pos = moveWithCollisions(zone.info, pos, { x: 0.2, y: 0 }, r);
    assert.ok(Math.abs(pos.x - (3 - r)) < 1e-9, `x = ${pos.x}`);
    assert.ok(!boxCollides(zone.info, pos, r));
  });

  it("glisse le long d'un mur en diagonale", () => {
    let pos = { x: 2.5, y: 2.5 };
    for (let i = 0; i < 5; i++) pos = moveWithCollisions(zone.info, pos, { x: 0.14, y: 0.14 }, r);
    assert.ok(pos.x <= 3 - r + 1e-9);
    assert.ok(pos.y > 3.1, "l'axe libre continue d'avancer");
  });

  it("ne sort jamais de la grille ni ne traverse les obstacles", () => {
    let pos = { x: 1.5, y: 1.5 };
    for (let i = 0; i < 50; i++) {
      pos = moveWithCollisions(zone.info, pos, { x: -0.2, y: -0.2 }, r);
      assert.ok(!boxCollides(zone.info, pos, r));
    }
    assert.ok(Math.abs(pos.x - (1 + r)) < 1e-9 && Math.abs(pos.y - (1 + r)) < 1e-9);
  });

  it("passe par l'ouverture sous le mur", () => {
    let pos = { x: 1.5, y: 4.5 };
    for (let i = 0; i < 20; i++) pos = moveWithCollisions(zone.info, pos, { x: 0.2, y: 0 }, r);
    assert.ok(pos.x > 4, `x = ${pos.x}`);
  });
});
