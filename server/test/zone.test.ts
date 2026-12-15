import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collides } from "../../shared/simulation.ts";
import { MONSTER_TYPES, MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { LOOT_TABLES } from "../src/content/loot.ts";
import { ITEMS_BY_ID } from "../src/content/items.ts";
import { ZONES } from "../src/content/zones.ts";
import { findPath } from "../src/pathfinding.ts";
import { createDefaultZone, zoneFromDef, zoneFromMap } from "../src/zone.ts";

describe("zones et contenu", () => {
  it("chaque zone est rectangulaire, close, et ses points d'apparition sont libres et accessibles", () => {
    for (const def of ZONES) {
      const z = zoneFromDef(def);
      assert.equal(z.info.tiles.length, z.info.height);
      for (const row of z.info.tiles) assert.equal(row.length, z.info.width);
      // Bord fermé : on ne sort jamais de la carte.
      for (let x = 0; x < z.info.width; x++) {
        assert.equal(z.info.tiles[0]![x], 1);
        assert.equal(z.info.tiles[z.info.height - 1]![x], 1);
      }
      assert.ok(!collides(z.info, z.playerSpawn));
      assert.ok(z.monsterSpawns.length > 0);
      for (const s of z.monsterSpawns) {
        assert.ok(!collides(z.info, s.pos, 0.35), `${def.id} : apparition bloquée en ${s.pos.x},${s.pos.y}`);
        assert.ok(findPath(z.info, z.playerSpawn, s.pos), `${def.id} : ${s.type} inaccessible en ${s.pos.x},${s.pos.y}`);
      }
    }
  });

  it("Járnviðr : niveaux 1 à 10, trois types de monstres de niveaux croissants", () => {
    const def = ZONES.find((z) => z.id === "jarnvidr")!;
    assert.deepEqual(def.levels, [1, 10]);
    const z = createDefaultZone();
    const types = [...new Set(z.monsterSpawns.map((s) => s.type))];
    assert.equal(types.length, 3);
    const levels = types.map((t) => MONSTER_TYPES_BY_ID.get(t)!.level).sort((a, b) => a - b);
    for (const l of levels) assert.ok(l >= 1 && l <= 10);
    assert.ok(levels[0]! < levels[1]! && levels[1]! < levels[2]!);
  });

  it("chaque monstre a une table de butin qui ne contient que des objets connus, dont une âme rare", () => {
    for (const m of MONSTER_TYPES) {
      const table = LOOT_TABLES[m.id];
      assert.ok(table && table.length > 0, `pas de butin pour ${m.id}`);
      const kinds = new Set<string>();
      for (const e of table) {
        const def = ITEMS_BY_ID.get(e.item);
        assert.ok(def, `objet inconnu ${e.item}`);
        assert.ok(e.chance > 0 && e.chance <= 1);
        kinds.add(def.kind);
        if (def.kind === "soul") assert.ok(e.chance <= 0.02, "les âmes sont rares");
      }
      assert.deepEqual([...kinds].sort(), ["equipment", "material", "soul"]);
    }
  });

  it("refuse un plan non rectangulaire ou sans point d'apparition", () => {
    assert.throws(() => zoneFromMap("x", "X", ["###", "#P", "###"]));
    assert.throws(() => zoneFromMap("x", "X", ["###", "#.#", "###"]));
    assert.throws(() => zoneFromMap("x", "X", ["###", "#P#", "#q#", "###"], { q: "type_inconnu" }));
  });
});
