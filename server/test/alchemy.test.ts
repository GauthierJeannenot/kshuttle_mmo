/**
 * Potions de renfort de l'Alchimiste (contrat 2.19) : recettes de Préparation, potions de vitesse d'attaque et
 * huiles d'arme, lancer sur un allié, reprise automatique.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { POTION_THROW_RANGE } from "../../shared/protocol.ts";
import { addItems, countItem, createItem } from "../src/character.ts";
import { RECIPES_BY_ID } from "../src/content/recipes.ts";
import { parseAutoConfig } from "../src/persistence.ts";
import { parseClientMessage } from "../src/validate.ts";
import { World } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";
import { jobData } from "./helpers.ts";

const MAP = ["####################", "#P.................#", "####################"];
const zone = zoneFromMap("t", "Test", MAP, {});

function setup(skills: Record<string, number> = {}, rng: () => number = () => 0) {
  const world = new World(zone, { rng, spawnMonsters: false });
  const data = jobData("t", zone.playerSpawn, "alchemist", skills);
  data.currency = 10_000;
  const p = world.addPlayer({ characterId: 1, name: "Alka", data });
  world.drainOutbox();
  return { world, p };
}

function give(p: { data: Parameters<typeof addItems>[0] }, def: string, quantity = 1): string {
  const item = createItem(def, { quantity });
  addItems(p.data, [item]);
  return p.data.inventory.find((i) => i.def === def)!.uid;
}

describe("recettes de Préparation", () => {
  it("exigent Préparation au bon niveau, consomment composants et monnaie, donnent la potion", () => {
    const { world, p } = setup({ prepare_potion: 1 });
    give(p, "glowmoss_tuft", 8);
    give(p, "root_dew", 2);
    const before = p.data.currency;
    assert.equal(world.craft(p.id, "vigor_draught", 0), "ok");
    assert.equal(countItem(p.data, "vigor_draught"), 1);
    const moss = RECIPES_BY_ID.get("vigor_draught")!.materials.find((m) => m.item === "glowmoss_tuft")!.quantity;
    assert.equal(countItem(p.data, "glowmoss_tuft"), 8 - moss);
    assert.equal(p.data.currency, before - RECIPES_BY_ID.get("vigor_draught")!.currency);
    // Huiles : Préparation 3.
    give(p, "bog_glimmer", 3);
    assert.equal(world.craft(p.id, "ember_oil", 0), "not_unlocked");
    // Ni éclats ni élément.
    assert.equal(world.craft(p.id, "vigor_draught", 1), "invalid_item");
    assert.equal(world.craft(p.id, "vigor_draught", 0, "fire"), "invalid_item");
  });

  it("refusées hors de l'Alchimiste", () => {
    const world = new World(zone, { rng: () => 0, spawnMonsters: false });
    const data = jobData("t", zone.playerSpawn, "smith");
    const p = world.addPlayer({ characterId: 2, name: "Brokk", data });
    give(p, "glowmoss_tuft", 4);
    give(p, "root_dew", 1);
    assert.equal(world.craft(p.id, "vigor_draught", 0), "not_unlocked");
  });

  it("chance : Préparation et Science des potions la montent, la difficulté la baisse ; recette annoncée avec sa compétence", () => {
    const low = setup({ prepare_potion: 1 });
    const high = setup({ prepare_potion: 10, potion_research: 10 });
    const r = (w: World, id: string, recipe: string) => w.recipesFor(id).find((x) => x.id === recipe)!;
    assert.equal(r(high.world, high.p.id, "vigor_draught").baseChance - r(low.world, low.p.id, "vigor_draught").baseChance, 37);
    assert.ok(r(high.world, high.p.id, "berserkr_draught").baseChance < r(high.world, high.p.id, "vigor_draught").baseChance);
    assert.deepEqual(r(low.world, low.p.id, "fury_draught").requires, { skill: "prepare_potion", level: 5 });
    assert.equal(r(low.world, low.p.id, "ash_blade").requires, undefined);
  });

  it("échec : composants perdus, rien d'obtenu", () => {
    const { world, p } = setup({ prepare_potion: 1 }, () => 0.99);
    give(p, "glowmoss_tuft", RECIPES_BY_ID.get("vigor_draught")!.materials.find((m) => m.item === "glowmoss_tuft")!.quantity);
    give(p, "root_dew", 1);
    assert.equal(world.craft(p.id, "vigor_draught", 0), "ok");
    assert.equal(countItem(p.data, "vigor_draught"), 0);
    assert.equal(countItem(p.data, "glowmoss_tuft"), 0);
    const result = world.drainOutbox().find((o) => o.msg.t === "craft_result");
    assert.ok(result && result.msg.t === "craft_result" && !result.msg.success);
  });
});

describe("potions de renfort", () => {
  it("vitesse d'attaque : renfort d'objet sans recharge, la plus récente remplace l'autre, cumulable avec une compétence", () => {
    const { world, p } = setup();
    const delay0 = p.stats.derived.attackDelayMs;
    give(p, "vigor_draught", 2);
    assert.equal(world.useItem(p.id, p.data.inventory.find((i) => i.def === "vigor_draught")!.uid), "ok");
    assert.ok(p.stats.derived.attackDelayMs < delay0);
    assert.equal(p.itemCooldownUntil, 0);
    assert.equal(world.useItem(p.id, p.data.inventory.find((i) => i.def === "vigor_draught")!.uid), "ok");
    assert.equal(p.buffs.filter((b) => b.item).length, 1);
    const self = world.selfState(p, 0);
    const buff = self.buffs.find((b) => b.item === "vigor_draught")!;
    assert.equal(buff.stat, "aspdPct");
    assert.equal(buff.amount, 10);
    assert.equal(buff.skill, undefined);
    // Une compétence de vitesse s'y ajoute.
    p.buffs.push({ skill: "forge_fever", stat: "aspdPct", amount: 15, until: world.time + 60 });
    assert.equal(p.buffs.filter((b) => b.stat === "aspdPct").length, 2);
  });

  it("niveau requis : le Breuvage de fougue attend le niveau 20", () => {
    const { world, p } = setup();
    p.data.level = 10;
    const uid = give(p, "fury_draught");
    assert.equal(world.useItem(p.id, uid), "not_unlocked");
  });

  it("huile : élément de l'arme, une seule à la fois ; perdue à la mort", () => {
    const { world, p } = setup();
    give(p, "ember_oil");
    give(p, "rime_oil");
    assert.equal(world.useItem(p.id, p.data.inventory.find((i) => i.def === "ember_oil")!.uid), "ok");
    assert.equal(world.selfState(p, 0).buffs.find((b) => b.item)?.element, "fire");
    assert.equal(world.useItem(p.id, p.data.inventory.find((i) => i.def === "rime_oil")!.uid), "ok");
    const oils = world.selfState(p, 0).buffs.filter((b) => b.item);
    assert.deepEqual(oils.map((b) => b.element), ["water"]);
    (world as unknown as { killPlayer(p: unknown, s: string): void }).killPlayer(p, "m1");
    assert.equal(p.buffs.length, 0);
  });

  it("lancer sur un allié : Lancer de potion exigé, portée, niveau du receveur", () => {
    const { world, p } = setup({ potion_toss: 1 });
    const other = world.addPlayer({ characterId: 2, name: "Sif", data: jobData("t", { x: zone.playerSpawn.x + 2, y: zone.playerSpawn.y }, "guardian") });
    const uid = give(p, "vigor_draught", 3);
    assert.equal(world.useItem(p.id, uid, other.id), "ok");
    assert.equal(other.buffs.find((b) => b.item)?.item, "vigor_draught");
    assert.equal(p.buffs.length, 0);
    other.pos = { x: p.pos.x + POTION_THROW_RANGE + 1, y: p.pos.y };
    assert.equal(world.useItem(p.id, uid, other.id), "out_of_range");
    // Potion de soin : pas par ce lancer.
    const mead = give(p, "mead_sip");
    other.pos = { ...p.pos };
    assert.equal(world.useItem(p.id, mead, other.id), "invalid_item");
    // Sans la compétence.
    const plain = setup();
    const ally = plain.world.addPlayer({ characterId: 3, name: "Ull", data: jobData("t", zone.playerSpawn, "guardian") });
    assert.equal(plain.world.useItem(plain.p.id, give(plain.p, "vigor_draught"), ally.id), "not_unlocked");
  });

  it("auto : reboit la meilleure potion de vitesse quand la sienne expire, seulement si coché", () => {
    const { world, p } = setup();
    give(p, "vigor_draught", 2);
    world.step();
    assert.equal(countItem(p.data, "vigor_draught"), 2);
    world.setAutoConfig(p.id, { ...p.data.autoCombat.config, buffPotions: true });
    world.step();
    assert.equal(countItem(p.data, "vigor_draught"), 1);
    world.step();
    assert.equal(countItem(p.data, "vigor_draught"), 1);
    // Expirée : une autre.
    for (const b of p.buffs) b.until = world.time;
    world.step();
    assert.equal(countItem(p.data, "vigor_draught"), 0);
  });
});

describe("protocole 2.19", () => {
  it("use_item.target et config.buffPotions validés et sauvegardés", () => {
    const ok = parseClientMessage(JSON.stringify({ t: "use_item", item: "a", target: "p2" }));
    assert.ok("msg" in ok && ok.msg.t === "use_item" && ok.msg.target === "p2");
    const bad = parseClientMessage(JSON.stringify({ t: "use_item", item: "a", target: 3 }));
    assert.ok(!("msg" in bad));
    assert.equal(parseAutoConfig({ buffPotions: true }).buffPotions, true);
    assert.equal(parseAutoConfig({}).buffPotions, undefined);
  });
});
