/**
 * Compétences de butin : Flair du nain (forgeron, composants de forge d'arme) et Cueillette (alchimiste,
 * composants des potions débloquées), second tirage ciblé, valable pour le groupe.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { World } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";
import { jobData } from "./helpers.ts";

const MAP = ["####################", "#P.................#", "####################"];
const zone = zoneFromMap("t", "Test", MAP, {});

function setup(rng: () => number) {
  const world = new World(zone, { rng, spawnMonsters: false });
  let id = 1;
  const add = (job: Parameters<typeof jobData>[2], skills: Record<string, number> = {}) =>
    world.addPlayer({ characterId: id++, name: `P${id}`, data: jobData("t", zone.playerSpawn, job, skills) });
  return { world, add };
}

const defs = (items: Array<{ def: string }>) => items.map((i) => i.def).sort();

describe("Flair du nain", () => {
  it("retire seulement les composants de forge d'arme (principal, pierre élémentaire, éclat d'étoile)", () => {
    const { world, add } = setup(() => 0);
    const smith = add("smith", { hilt_binding: 1, ore_sense: 5 });
    assert.equal(smith.passives.loot.weapon, 50);
    // Loup de fer : pierre de Muspell, croc de fer, pelage du crépuscule, éclat d'étoile, âme…
    assert.deepEqual(defs(world.bonusLoot("iron_wolf", [smith])), ["ember_stone", "iron_fang", "star_shard"]);
  });

  it("joue pour un membre du groupe qui partage la victoire, rien quand le tirage échoue", () => {
    const { world, add } = setup(() => 0);
    const other = add("merchant");
    const smith = add("smith", { hilt_binding: 1, ore_sense: 1 });
    assert.deepEqual(world.bonusLoot("iron_wolf", [other]), []);
    assert.equal(world.bonusLoot("iron_wolf", [other, smith]).length, 3);
    const miss = setup(() => 0.99);
    const s2 = miss.add("smith", { hilt_binding: 1, ore_sense: 5 });
    assert.deepEqual(miss.world.bonusLoot("iron_wolf", [s2]), []);
  });
});

describe("Cueillette", () => {
  it("retire les composants des potions débloquées par la Préparation", () => {
    const { world, add } = setup(() => 0);
    const low = add("alchemist", { prepare_potion: 1, forage: 5 });
    const high = add("alchemist", { prepare_potion: 3, forage: 5 });
    assert.equal(low.passives.loot.potion, 50);
    // Niveau 1 : Breuvage de vivacité (touffe de mousse, rosée) ; rien sur le loup de fer.
    assert.deepEqual(world.bonusLoot("iron_wolf", [low]), []);
    assert.deepEqual(defs(world.bonusLoot("moss_wight", [low])), ["glowmoss_tuft", "root_dew"]);
    // Niveau 3 : les huiles ajoutent croc de fer et pelage du crépuscule.
    assert.deepEqual(defs(world.bonusLoot("iron_wolf", [high])), ["dusk_pelt", "iron_fang"]);
  });
});
