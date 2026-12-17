/**
 * Paliers de chasse : cycles qui s'allongent de 25 %, récompenses dans l'ordre du pilotage.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { newCharacterData } from "../src/character.ts";
import { jobData } from "./helpers.ts";
import { cycleLength, HUNTS, huntInfo, tierKills } from "../src/content/hunts.ts";
import { ITEMS_BY_ID } from "../src/content/items.ts";
import { MONSTER_TYPES } from "../src/content/monsters.ts";
import { parseHunts } from "../src/persistence.ts";
import { World, type PrivateMessage } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";

const zone = zoneFromMap("t", "Test", ["#####", "#P..#", "#####"], {});

function setup() {
  const world = new World(zone, { rng: () => 0.1, spawnMonsters: false });
  const p = world.addPlayer({ characterId: 1, name: "J1", data: jobData("t", zone.playerSpawn, "archer", { ash_arrow: 1 }) });
  return { world, p };
}

function rewards(world: World): Extract<PrivateMessage, { t: "hunt_reward" }>[] {
  return world
    .drainOutbox()
    .map((o) => o.msg)
    .filter((m): m is Extract<PrivateMessage, { t: "hunt_reward" }> => m.t === "hunt_reward");
}

describe("contenu des paliers", () => {
  it("chaque monstre a ses paliers : métal, monnaie, monnaie de chasse, puis son âme", () => {
    // Les serviteurs de boss (contrat 2.13) n'ont pas de paliers.
    for (const m of MONSTER_TYPES.filter((t) => !t.escort)) {
      const def = HUNTS.get(m.id)!;
      assert.ok(def, m.id);
      assert.deepEqual(def.tiers.map((t) => t.reward.kind), ["item", "currency", "huntCurrency", "item"]);
      const first = def.tiers[0]!.reward;
      assert.ok(first.kind === "item" && ["alloy", "armor_reinforcement"].includes(first.item));
      const last = def.tiers[3]!.reward;
      assert.ok(last.kind === "item" && ITEMS_BY_ID.get(last.item)?.kind === "soul");
      const soulRarity = ITEMS_BY_ID.get(last.kind === "item" ? last.item : "")!;
      assert.equal(def.cycle, soulRarity.kind === "soul" && soulRarity.rarity === "epic" ? 250 : 150);
      const currency = def.tiers[1]!.reward;
      assert.equal(currency.kind === "currency" ? currency.amount : 0, 35 * m.level);
      assert.equal(huntInfo(m.id).tiers.length, 4);
    }
  });

  it("chaque cycle dure 25 % de plus", () => {
    const def = HUNTS.get("moss_wight")!;
    assert.equal(cycleLength(def, 0), 150);
    assert.equal(cycleLength(def, 1), 188);
    assert.equal(cycleLength(def, 2), 234);
    assert.deepEqual(tierKills(def, 0), [38, 75, 113, 150]);
  });
});

describe("progression des paliers", () => {
  it("chaque palier tombe à son seuil, puis le cycle suivant commence", () => {
    const { world, p } = setup();
    const kills = tierKills(HUNTS.get("moss_wight")!, 0);
    const got: ReturnType<typeof rewards> = [];
    for (let i = 0; i < kills[3]!; i++) {
      world.advanceHunt(p, "moss_wight");
      got.push(...rewards(world));
    }
    assert.deepEqual(got.map((r) => r.kills), kills);
    assert.equal(got[0]!.items[0]?.def, "armor_reinforcement");
    assert.equal(got[1]!.currency, 35);
    assert.equal(got[2]!.huntCurrency, 4);
    assert.equal(got[3]!.items[0]?.def, "soul_moss_wight");
    assert.equal(p.data.currency, 35);
    assert.equal(p.data.huntCurrency, 4);
    assert.deepEqual(p.data.hunts.moss_wight, { kills: 0, cycles: 1 });
    assert.deepEqual(world.selfState(p, 0).hunts.moss_wight, { kills: 0, cycles: 1 });

    // Deuxième cycle : premier palier à 47 victoires (188 × 0,25), et non plus 38.
    for (let i = 0; i < 46; i++) world.advanceHunt(p, "moss_wight");
    assert.equal(rewards(world).length, 0);
    world.advanceHunt(p, "moss_wight");
    assert.equal(rewards(world)[0]?.kills, 47);
  });

  it("tuer un monstre fait avancer la chasse de celui qui l'a attribué", () => {
    const z = zoneFromMap("t", "Test", ["######", "#P.w.#", "######"], { w: "moss_wight" });
    // Deux premiers tirages à 0 (critique, puis toucher : la CHA du vættelin empêche le critique) ; ensuite 0,99, pas de butin.
    let forced = 2;
    const world = new World(z, { rng: () => (forced-- > 0 ? 0 : 0.99), spawnMonsters: true });
    const p = world.addPlayer({ characterId: 1, name: "J1", data: jobData("t", z.playerSpawn, "archer", { ash_arrow: 1 }) });
    const m = world.allMonsters()[0]!;
    m.hp = 1;
    assert.equal(world.useSkill(p.id, "ash_arrow", m.id), "ok");
    assert.deepEqual(p.data.hunts.moss_wight, { kills: 1, cycles: 0 });
  });

  it("persistance : progression relue, entrées invalides ignorées", () => {
    assert.deepEqual(parseHunts({ a: { kills: 3, cycles: 1 }, b: { kills: "x" }, c: null }), { a: { kills: 3, cycles: 1 } });
    assert.deepEqual(parseHunts(null), {});
  });
});
