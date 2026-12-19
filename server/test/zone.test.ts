import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collides } from "../../shared/simulation.ts";
import { TILE } from "../../shared/protocol.ts";
import { MONSTER_TYPES, MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { BOSS_ONLY_SLOTTED_MIN_LEVEL, LOOT_TABLES, REFERENCE_KILLS_PER_HOUR, SLOTTED_FARM_HOURS, SOUL_FARM_HOURS } from "../src/content/loot.ts";
import { ITEMS_BY_ID } from "../src/content/items.ts";
import { ZONES } from "../src/content/zones.ts";
import { findPath } from "../src/pathfinding.ts";
import { checkGateLinks, createAllZones, createDefaultZone, gateAt, zoneFromDef, zoneFromMap } from "../src/zone.ts";

describe("zones et contenu", () => {
  it("la grille dit la nature des obstacles : rocher, arbre, eau (contrat 2.10)", () => {
    const z = zoneFromDef({ id: "t", name: "T", levels: [1, 1], spawns: {}, map: ["#T~", "#P#", "###"] });
    assert.deepEqual(z.info.tiles[0], [TILE.rock, TILE.tree, TILE.water]);
    assert.equal(z.info.tiles[1]![1], TILE.floor);
  });

  it("chaque zone est rectangulaire, close, et ses points d'apparition sont libres et accessibles", () => {
    for (const def of ZONES) {
      const z = zoneFromDef(def);
      assert.equal(z.info.tiles.length, z.info.height);
      for (const row of z.info.tiles) assert.equal(row.length, z.info.width);
      // Bord fermé : on ne sort jamais de la carte, sauf par une porte (qui change de zone).
      const closed = (x: number, y: number) => z.info.tiles[y]![x] !== 0 || gateAt(z, { x: x + 0.5, y: y + 0.5 }) !== undefined;
      for (let x = 0; x < z.info.width; x++) {
        assert.ok(closed(x, 0), `${def.id} : bord nord ouvert en ${x}`);
        assert.ok(closed(x, z.info.height - 1), `${def.id} : bord sud ouvert en ${x}`);
      }
      for (let y = 0; y < z.info.height; y++) {
        assert.ok(closed(0, y), `${def.id} : bord ouest ouvert en ${y}`);
        assert.ok(closed(z.info.width - 1, y), `${def.id} : bord est ouvert en ${y}`);
      }
      assert.ok(!collides(z.info, z.playerSpawn));
      // La ville est une zone sûre, sans monstres ; les zones de chasse en ont.
      if (def.id === "town") assert.equal(z.monsterSpawns.length, 0);
      else assert.ok(z.monsterSpawns.length > 0);
      for (const s of z.monsterSpawns) {
        assert.ok(!collides(z.info, s.pos, 0.35), `${def.id} : apparition bloquée en ${s.pos.x},${s.pos.y}`);
        assert.ok(findPath(z.info, z.playerSpawn, s.pos), `${def.id} : ${s.type} inaccessible en ${s.pos.x},${s.pos.y}`);
      }
    }
  });

  it("Járnviðr : niveaux 1 à 10, cinq types de monstres de niveaux croissants", () => {
    const def = ZONES.find((z) => z.id === "jarnvidr")!;
    assert.deepEqual(def.levels, [1, 10]);
    const z = zoneFromDef(def);
    const types = [...new Set(z.monsterSpawns.map((s) => s.type))];
    assert.equal(types.length, 5);
    const levels = types.map((t) => MONSTER_TYPES_BY_ID.get(t)!.level).sort((a, b) => a - b);
    for (const l of levels) assert.ok(l >= 1 && l <= 10);
    for (let i = 1; i < levels.length; i++) assert.ok(levels[i - 1]! < levels[i]!);
  });

  it("chaque monstre a une table de butin : composants de forge, éclat d'étoile, une âme à 0,01 %, équipement à emplacements très rare, armes de son niveau", () => {
    // Boss et serviteurs (contrat 2.13) : voir « boss de zone ».
    for (const m of MONSTER_TYPES.filter((t) => !t.mvp && !t.escort)) {
      const table = LOOT_TABLES[m.id];
      assert.ok(table && table.length > 0, `pas de butin pour ${m.id}`);
      const kinds = new Set<string>();
      for (const e of table) {
        assert.ok(e.chance > 0 && e.chance <= 1);
        if (!e.item) {
          assert.ok(e.slottedFromZone, "entrée sans objet : équipement à emplacements d'une zone");
          // Même temps de chasse sur tous les monstres (19/12/2026) : 0,01 % sur le plus rapide à tuer, relevé ailleurs.
          const ref = REFERENCE_KILLS_PER_HOUR[m.id];
          if (ref) assert.ok(Math.abs(ref.kills * e.chance * SLOTTED_FARM_HOURS - 1) < 0.01, `${m.id} : emplacements en ${SLOTTED_FARM_HOURS} h`);
          else assert.ok(e.chance <= 0.0001, "équipement à emplacements très rare");
          assert.equal(e.slottedMaxLevel, BOSS_ONLY_SLOTTED_MIN_LEVEL - 1, "les pièces du haut sont réservées aux boss");
          kinds.add("slotted");
          continue;
        }
        const def = ITEMS_BY_ID.get(e.item);
        assert.ok(def, `objet inconnu ${e.item}`);
        if (def.kind === "equipment") {
          // Armes sans emplacement (19/12) : une arme de la zone du monstre, taux de 0,01 % à 1 %.
          assert.ok(e.weaponDrop && def.weapon, `${e.item} : seules les armes tombent sans emplacement`);
          assert.ok(e.chance >= 0.0001 && e.chance <= 0.01, `${e.item} sur ${m.id} : taux ${e.chance}`);
          continue;
        }
        kinds.add(def.kind);
        if (def.kind === "soul") {
          // Même temps de chasse sur tous les monstres (19/12/2026) : le 0,01 % de Ragnarok sur le plus rapide à tuer.
          const ref = REFERENCE_KILLS_PER_HOUR[m.id];
          if (ref) assert.ok(Math.abs(ref.kills * e.chance * SOUL_FARM_HOURS - 1) < 0.01, `${m.id} : âme en ${SOUL_FARM_HOURS} h`);
          else assert.equal(e.chance, 0.0001, "âmes au taux de Ragnarok");
        }
      }
      assert.deepEqual([...kinds].sort(), ["material", "slotted", "soul"]);
    }
  });

  it("refuse un plan non rectangulaire ou sans point d'apparition", () => {
    assert.throws(() => zoneFromMap("x", "X", ["###", "#P", "###"]));
    assert.throws(() => zoneFromMap("x", "X", ["###", "#.#", "###"]));
    assert.throws(() => zoneFromMap("x", "X", ["###", "#P#", "#q#", "###"], { q: "type_inconnu" }));
  });
});

describe("portes entre zones", () => {
  it("chaîne Járnviðr ↔ Hrímheiðr ↔ Niðafjöll, ville carrefour reliée à chaque zone, chaque porte a sa porte d'arrivée", () => {
    const zones = createAllZones();
    assert.deepEqual(zones.map((z) => z.info.id), ["town", "jarnvidr", "hrimheidr", "nidafjoll"]);
    assert.equal(createDefaultZone().info.id, "town");
    const link = (from: string) => zones.find((z) => z.info.id === from)!.gates.map((g) => g.to).sort();
    assert.deepEqual(link("town"), ["hrimheidr", "jarnvidr", "nidafjoll"]);
    assert.deepEqual(link("jarnvidr"), ["hrimheidr", "town"]);
    assert.deepEqual(link("hrimheidr"), ["jarnvidr", "nidafjoll", "town"]);
    assert.deepEqual(link("nidafjoll"), ["hrimheidr", "town"]);
    for (const z of zones) {
      for (const g of z.gates) {
        assert.ok(!collides(z.info, g.landing), `${z.info.id} : arrivée de la porte ${g.id} bloquée`);
        assert.equal(gateAt(z, g.landing), undefined, "on n'arrive pas sur une porte");
        assert.ok(findPath(z.info, z.playerSpawn, g.landing), `${z.info.id} : porte ${g.id} inaccessible`);
      }
    }
  });

  it("niveaux des zones et de leurs monstres", () => {
    for (const [id, lo, hi] of [["hrimheidr", 10, 20], ["nidafjoll", 20, 30]] as const) {
      const def = ZONES.find((z) => z.id === id)!;
      assert.deepEqual(def.levels, [lo, hi]);
      const types = [...new Set(zoneFromDef(def).monsterSpawns.map((s) => s.type))];
      assert.equal(types.length, 3);
      for (const t of types) {
        const l = MONSTER_TYPES_BY_ID.get(t)!.level;
        assert.ok(l >= lo && l <= hi, `${t} niveau ${l}`);
      }
    }
  });

  it("refuse une porte sans destination ou vers une porte absente", () => {
    assert.throws(() => zoneFromMap("x", "X", ["####", "#P.1", "####"]));
    const a = zoneFromMap("a", "A", ["####", "#P.1", "####"], {}, { "1": { to: "b", arrival: "2" } });
    const b = zoneFromMap("b", "B", ["####", "1.P#", "####"], {}, { "1": { to: "a", arrival: "1" } });
    assert.throws(() => checkGateLinks([a, b]));
  });
});
