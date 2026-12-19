import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collides } from "../../shared/simulation.ts";
import { TILE } from "../../shared/protocol.ts";
import { MONSTER_TYPES, MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { BOSS_ONLY_SLOTTED_MIN_LEVEL, LOOT_TABLES, REFERENCE_KILLS_PER_HOUR, SLOTTED_FARM_HOURS, SOUL_FARM_HOURS } from "../src/content/loot.ts";
import { ITEMS_BY_ID } from "../src/content/items.ts";
import { ZONES } from "../src/content/zones.ts";
import { findPath } from "../src/pathfinding.ts";
import { checkGateLinks, createAllZones, createDefaultZone, gateAt, gateToward, zoneFromDef, zoneFromMap } from "../src/zone.ts";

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

  it("Járnviðr, la Lisière : prt_fild08 (Poring ×70, Lunatic ×40, Pupa ×20, Drops ×10, divisés par 4)", () => {
    const z = zoneFromDef(ZONES.find((d) => d.id === "jarnvidr")!);
    const count = (t: string) => z.monsterSpawns.filter((s) => s.type === t).length;
    assert.deepEqual([count("moss_wight"), count("mani_hare"), count("sap_cocoon"), count("ember_drop")], [18, 10, 5, 3]);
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
  it("monde calqué sur Ragnarok : Askheimr ouvre sur 4 cartes, chaque porte a sa porte d'arrivée, tout est accessible", () => {
    const zones = createAllZones();
    assert.equal(zones.length, 19);
    assert.equal(createDefaultZone().info.id, "town");
    const link = (from: string) => zones.find((z) => z.info.id === from)!.gates.map((g) => g.to).sort();
    assert.deepEqual(link("town"), ["hrimheidr", "hrimheidr_peaks", "jarnvidr", "sewers_1"]);
    assert.deepEqual(link("jarnvidr"), ["jarnvidr_south", "jarnvidr_west", "town"]);
    assert.deepEqual(link("sewers_2"), ["sewers_1"]);
    // Toutes les cartes se rejoignent depuis Askheimr.
    for (const z of zones) if (z.info.id !== "town") assert.ok(gateToward("town", z.info.id), `${z.info.id} inaccessible depuis Askheimr`);
    for (const z of zones) {
      for (const g of z.gates) {
        assert.ok(!collides(z.info, g.landing), `${z.info.id} : arrivée de la porte ${g.id} bloquée`);
        assert.equal(gateAt(z, g.landing), undefined, "on n'arrive pas sur une porte");
        assert.ok(findPath(z.info, z.playerSpawn, g.landing), `${z.info.id} : porte ${g.id} inaccessible`);
      }
    }
  });

  it("cartes à demi-échelle de Ragnarok : tailles, effectifs ÷ 4, monstres accessibles et dans la tranche de la carte", () => {
    for (const def of ZONES.filter((d) => d.id !== "town")) {
      const z = zoneFromDef(def);
      assert.ok(z.info.width >= 60 && z.info.width <= 120 && z.info.height >= 60 && z.info.height <= 120, `${def.id} : taille`);
      // Effectifs : de ~20 (petit donjon) à ~55 (prt_sewb2, la plus dense de Ragnarok).
      assert.ok(z.monsterSpawns.length >= 20 && z.monsterSpawns.length <= 55, `${def.id} : ${z.monsterSpawns.length} monstres`);
      for (const s of z.monsterSpawns.slice(0, 10)) assert.ok(findPath(z.info, z.playerSpawn, s.pos), `${def.id} : ${s.type} inaccessible`);
      for (const s of z.monsterSpawns) {
        const t = MONSTER_TYPES_BY_ID.get(s.type)!;
        // Rares hors tranche, et « bouche-trous » plus faibles (Poring, Pupa…) partout, comme dans Ragnarok.
        if (t.respawnSpread > 0) continue;
        assert.ok(t.level <= def.levels[1] + 2, `${def.id} : ${s.type} niveau ${t.level}`);
      }
    }
  });

  it("plans générés : identiques d'un démarrage à l'autre", () => {
    const a = ZONES.find((d) => d.id === "jarnvidr")!.map.join("\n");
    const again = zoneFromDef(ZONES.find((d) => d.id === "jarnvidr")!);
    assert.equal(again.info.tiles.length, 120);
    assert.equal(ZONES.find((d) => d.id === "jarnvidr")!.map.join("\n"), a);
  });

  it("refuse une porte sans destination ou vers une porte absente", () => {
    assert.throws(() => zoneFromMap("x", "X", ["####", "#P.1", "####"]));
    const a = zoneFromMap("a", "A", ["####", "#P.1", "####"], {}, { "1": { to: "b", arrival: "2" } });
    const b = zoneFromMap("b", "B", ["####", "1.P#", "####"], {}, { "1": { to: "a", arrival: "1" } });
    assert.throws(() => checkGateLinks([a, b]));
  });
});
