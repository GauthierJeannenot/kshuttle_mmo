import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collides } from "../../shared/simulation.ts";
import { findPath, findTilePath, segmentClear } from "../src/pathfinding.ts";
import { zoneFromMap } from "../src/zone.ts";

// Un mur vertical en x = 4, ouvert seulement en bas (ligne 5).
const zone = zoneFromMap("t", "Test", [
  "#########",
  "#P..#...#",
  "#...#...#",
  "#...#...#",
  "#...#...#",
  "#.......#",
  "#########",
]).info;

describe("recherche de chemin", () => {
  it("contourne un mur par l'ouverture", () => {
    const tiles = findTilePath(zone, { x: 2, y: 1 }, { x: 6, y: 1 })!;
    assert.ok(tiles, "chemin trouvé");
    assert.deepEqual(tiles.at(-1), { x: 6, y: 1 });
    assert.ok(tiles.some((t) => t.y === 5), "passe par la ligne ouverte");
    for (const t of tiles) assert.equal(zone.tiles[t.y]![t.x], 0);
  });

  it("ne coupe pas les coins en diagonale", () => {
    const tiles = findTilePath(zone, { x: 3, y: 4 }, { x: 5, y: 4 })!;
    // De (3,4) à (5,4) : il faut descendre en (3,5)/(4,5) ; jamais de saut (3,4)->(4,5) qui longe le mur.
    let prev = { x: 3, y: 4 };
    for (const t of tiles) {
      const dx = t.x - prev.x;
      const dy = t.y - prev.y;
      if (dx !== 0 && dy !== 0) {
        assert.equal(zone.tiles[prev.y]![prev.x + dx], 0);
        assert.equal(zone.tiles[prev.y + dy]![prev.x], 0);
      }
      prev = t;
    }
  });

  it("renvoie null pour une cible bloquée ou enclavée, [] pour la même tuile", () => {
    assert.equal(findTilePath(zone, { x: 1, y: 1 }, { x: 4, y: 2 }), null);
    const closed = zoneFromMap("c", "C", ["#######", "#P.#..#", "#..#..#", "#######"]).info;
    assert.equal(findTilePath(closed, { x: 1, y: 1 }, { x: 5, y: 1 }), null);
    assert.deepEqual(findTilePath(zone, { x: 2, y: 2 }, { x: 2, y: 2 }), []);
  });

  it("chemin lissé : se termine au point visé et chaque segment est franchissable", () => {
    const from = { x: 1.5, y: 1.5 };
    const to = { x: 6.7, y: 1.4 };
    const path = findPath(zone, from, to)!;
    assert.deepEqual(path.at(-1), to);
    let a = from;
    for (const b of path) {
      assert.ok(segmentClear(zone, a, b), `segment ${JSON.stringify(a)} -> ${JSON.stringify(b)} bloqué`);
      a = b;
    }
    // En ligne droite dans une salle vide : un seul point.
    assert.equal(findPath(zone, { x: 1.5, y: 1.5 }, { x: 3.5, y: 4.5 })!.length, 1);
  });

  it("point visé trop près d'un mur : on vise le centre de sa tuile", () => {
    const path = findPath(zone, { x: 1.5, y: 1.5 }, { x: 3.95, y: 2.5 })!;
    const end = path.at(-1)!;
    assert.ok(!collides(zone, end));
    assert.deepEqual(end, { x: 3.5, y: 2.5 });
  });
});
