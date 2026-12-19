/**
 * Marchand personnalisé (contrat 2.16) : chariot, Roue de braise, armes, Forgeron (raffinage plus sûr,
 * classement des forgerons et ATK des armes de forgerons classés).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FORGE_RANKING, JOB_WEAPONS, REFINE, SMITH_SAFE_REFINE_BONUS } from "../../shared/protocol.ts";
import { addItems, cartLoad, cartSlotsOf, computeStats, createItem, equip, newCharacterData } from "../src/character.ts";
import { equipmentDef } from "../src/content/items.ts";
import { RECIPES_BY_ID } from "../src/content/recipes.ts";
import { rollRefine } from "../src/equipment.ts";
import { craftPoints, ForgeRanking } from "../src/forge-ranking.ts";
import { itemsToRows, rowsToItems } from "../src/persistence.ts";
import { World, type Monster } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";
import { jobData } from "./helpers.ts";

const MAP = ["##########", "#P.w.....#", "##########"];
const zone = zoneFromMap("t", "Test", MAP, { w: "rime_boar" });

function setup(job: "merchant" | "smith" | "alchemist", skills: Record<string, number> = {}, rng: () => number = () => 0.5, ranking?: ForgeRanking) {
  const world = new World(zone, { rng, spawnMonsters: true, ...(ranking ? { forgeRanking: ranking } : {}) });
  const data = jobData("t", zone.playerSpawn, job, skills);
  data.currency = 100_000;
  const p = world.addPlayer({ characterId: 1, name: "Brokk", data });
  world.drainOutbox();
  const m = world.allMonsters()[0] as Monster;
  return { world, p, m };
}

describe("chariot", () => {
  it("10 emplacements par niveau de Chariot, 0 sans la compétence", () => {
    assert.equal(cartSlotsOf(jobData("t", zone.playerSpawn, "merchant")), 0);
    assert.equal(cartSlotsOf(jobData("t", zone.playerSpawn, "merchant", { pushcart: 3 })), 30);
    assert.equal(cartSlotsOf(jobData("t", zone.playerSpawn, "smith", { pushcart: 10 })), 100);
  });

  it("ranger puis sortir ; refus sans chariot, chariot plein ou en combat", () => {
    const { world, p } = setup("merchant", { pushcart: 1 });
    const herbs = createItem("glowmoss_tuft", { quantity: 5 });
    addItems(p.data, [herbs]);
    assert.equal(world.cartTransfer(p.id, "put", herbs.uid, 2), "ok");
    assert.equal(p.data.cart[0]!.quantity, 2);
    assert.equal(p.data.inventory.find((i) => i.def === "glowmoss_tuft")!.quantity, 3);
    assert.ok(p.cartDirty && p.inventoryDirty);
    // Plein : 10 objets différents.
    for (let i = 0; i < 9; i++) {
      const blade = createItem("ash_blade");
      addItems(p.data, [blade]);
      assert.equal(world.cartTransfer(p.id, "put", blade.uid, 1), "ok");
    }
    const extra = createItem("ash_blade");
    addItems(p.data, [extra]);
    assert.equal(world.cartTransfer(p.id, "put", extra.uid, 1), "cart_full");
    // Sortir marche même sans chariot actif (compétence oubliée).
    p.data.skills.base.pushcart = 0;
    assert.equal(world.cartTransfer(p.id, "put", extra.uid, 1), "not_unlocked");
    assert.equal(world.cartTransfer(p.id, "take", p.data.cart[0]!.uid, 2), "ok");
    // En combat : refusé.
    p.lastDamagedAt = world.time;
    assert.equal(world.cartTransfer(p.id, "take", p.data.cart[0]!.uid, 1), "in_combat");
  });

  it("le chariot est dessiné derrière le marchand qui en a un", () => {
    const { world, p } = setup("merchant", { pushcart: 1 });
    assert.equal(world.snapshot().find((e) => e.id === p.id)!.cart, true);
    p.data.skills.base.pushcart = 0;
    assert.equal(world.snapshot().find((e) => e.id === p.id)!.cart, undefined);
    assert.equal(world.selfState(p, Date.now()).cartSize, 0);
  });

  it("le chariot survit à la sauvegarde", () => {
    const data = newCharacterData("t", zone.playerSpawn, "merchant");
    data.cart.push(createItem("glowmoss_tuft", { quantity: 7 }), createItem("ash_blade"));
    const back = rowsToItems(itemsToRows(data));
    assert.deepEqual(back.cart.map((i) => [i.def, i.quantity]), [["glowmoss_tuft", 7], ["ash_blade", 1]]);
    assert.equal(back.inventory.length, data.inventory.length);
  });

  it("Roue de braise : plus le chariot est chargé, plus elle frappe fort", () => {
    const hit = (load: number) => {
      const { world, p, m } = setup("merchant", { pushcart: 10, ember_wheel: 1 });
      for (let i = 0; i < load; i++) p.data.cart.push(createItem("ash_blade"));
      assert.equal(cartLoad(p.data), load);
      m.hp = 1_000_000;
      p.pos = { x: m.pos.x - 1, y: m.pos.y };
      world.drainEvents();
      assert.equal(world.useSkill(p.id, "ember_wheel", m.id), "ok");
      for (let i = 0; i < 5; i++) world.step();
      return 1_000_000 - m.hp;
    };
    const empty = hit(0);
    const full = hit(100);
    assert.ok(empty > 0, "touche");
    assert.ok(full > empty * 1.4, `250 % contre 150 % (${full} contre ${empty})`);
  });
});

describe("armes et arbre du marchand", () => {
  it("marchand, forgeron, alchimiste : armes de Ragnarok (dague, épée, haches, masse ; 2.23)", () => {
    for (const job of ["merchant", "smith", "alchemist"] as const) assert.deepEqual([...JOB_WEAPONS[job]].sort(), ["axe_1h", "axe_2h", "dagger", "mace", "sword_1h"]);
    const c = jobData("t", zone.playerSpawn, "merchant");
    const knife = createItem("birch_knife");
    const bow = createItem("yew_bow");
    c.inventory.push(knife, bow);
    assert.equal(equip(c, knife.uid), "ok");
    assert.equal(equip(c, bow.uid), "wrong_job");
  });

  it("Maîtrise de la hache : +3 ATK par niveau à la hache", () => {
    const base = computeStats(jobData("t", zone.playerSpawn, "merchant")).derived.atk;
    const mastered = computeStats(jobData("t", zone.playerSpawn, "merchant", { axe_mastery: 10 })).derived.atk;
    assert.equal(mastered - base, 30);
  });
});

describe("forgeron", () => {
  it("raffinage : un palier sûr de plus", () => {
    const blade = equipmentDef("ash_blade")!;
    const safe = REFINE.weapon[1].safe;
    assert.equal(rollRefine(blade, safe, () => 0.99), "break");
    assert.equal(rollRefine(blade, safe, () => 0.99, SMITH_SAFE_REFINE_BONUS), "success");
    assert.equal(rollRefine(blade, safe + SMITH_SAFE_REFINE_BONUS, () => 0.99, SMITH_SAFE_REFINE_BONUS), "break");
  });

  it("points : 1, 3 ou 10 selon le niveau, seulement avec le Forgeron actif", () => {
    assert.deepEqual([1, 2, 3, 4].map(craftPoints), [1, 3, 10, 10]);
    for (const [job, expected] of [["smith", FORGE_RANKING.craftPoints[0]], ["merchant", 0]] as const) {
      const { world, p } = setup(job, {}, () => 0);
      const recipe = RECIPES_BY_ID.get("hand_axe")!;
      addItems(p.data, recipe.materials.map((m) => createItem(m.item, { quantity: m.quantity })));
      assert.equal(world.craft(p.id, "hand_axe", 0), "ok");
      assert.equal(p.data.forgePoints, expected, job);
      const made = p.data.inventory.find((i) => i.def === "hand_axe" && i.equip?.weapon?.crafter)!;
      assert.equal(made.equip!.weapon!.crafter, "Brokk", "toute arme forgée porte le nom du forgeron");
    }
  });

  it("classement : meilleurs d'abord, premier arrivé devant à égalité, 10 classés", () => {
    const r = new ForgeRanking();
    r.seed([{ name: "A", points: 50 }, { name: "B", points: 30 }]);
    r.set("C", 30);
    assert.deepEqual(r.top().map((e) => e.name), ["A", "B", "C"]);
    for (let i = 0; i < 12; i++) r.set(`F${i}`, 100 + i);
    assert.equal(r.top().length, FORGE_RANKING.size);
    assert.ok(!r.rankedNames().has("A"));
  });

  it("une arme d'un forgeron classé donne +10 ATK, et plus quand il sort du classement", () => {
    const ranking = new ForgeRanking();
    const { world, p } = setup("merchant", {}, () => 0.5, ranking);
    const axe = createItem("hand_axe", { state: { refine: 0, affixes: [], souls: [], crafter: "Eitri" } });
    addItems(p.data, [axe]);
    assert.equal(equip(p.data, axe.uid), "ok");
    world.useSkill(p.id, "basic_attack", null);
    const atk = () => {
      world.step();
      return world.selfState(p, Date.now()).derived.weaponAtk;
    };
    const before = atk();
    ranking.set("Eitri", 5);
    assert.equal(atk() - before, FORGE_RANKING.atkBonus);
    for (let i = 0; i < FORGE_RANKING.size; i++) ranking.set(`F${i}`, 100);
    assert.equal(atk(), before);
  });

  it("classement envoyé sur demande", () => {
    const ranking = new ForgeRanking();
    ranking.seed([{ name: "Eitri", points: 40 }]);
    const { world, p } = setup("smith", {}, () => 0.5, ranking);
    assert.deepEqual(world.forgeRankingFor(p.id), { t: "forge_ranking", entries: [{ name: "Eitri", points: 40 }], points: 0 });
  });
});
