/**
 * Homoncule de l'Alchimiste (contrat 2.21) : création et espèce, appel, faim et repas, XP partagée, points de
 * compétence, mort et résurrection, évolution, combat, sauvegarde.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HOMUNCULUS } from "../../shared/protocol.ts";
import { addItems, countItem, createItem } from "../src/character.ts";
import { addHomunXp, homunSkillPoints, homunStats, homunXpToNext, newHomun, parseHomun } from "../src/homunculus.ts";
import { parseClientMessage } from "../src/validate.ts";
import { World, type Monster } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";
import { jobData } from "./helpers.ts";

const MAP = ["##############", "#P....w......#", "##############"];
const zone = zoneFromMap("t", "Test", MAP, { w: "rime_boar" });

function setup(skills: Record<string, number> = { mokkurkalfi_call: 1, mokkurkalfi_mend: 5 }, monsters = false) {
  const world = new World(zone, { rng: () => 0.5, spawnMonsters: monsters });
  const data = jobData("t", zone.playerSpawn, "alchemist", skills);
  data.currency = 100_000;
  const p = world.addPlayer({ characterId: 1, name: "Alka", data });
  world.drainOutbox();
  return { world, p };
}

function ticks(world: World, n: number): void {
  for (let i = 0; i < n; i++) world.step();
}

function homunEntity(world: World) {
  return world.snapshot().find((e) => e.kind === "companion" && e.companionType === "homunculus");
}

describe("homoncule : création et appel", () => {
  it("création : Alchimiste avec Appel seulement ; présent dans le monde et dans self", () => {
    const { world, p } = setup({});
    assert.equal(world.homunCreate(p.id, "eir"), "not_unlocked");
    const ok = setup();
    assert.equal(ok.world.homunCreate(ok.p.id, "eir"), "ok");
    const self = ok.world.selfState(ok.p, 0).homun!;
    assert.equal(self.name, "Eirling");
    assert.equal(self.level, 1);
    assert.equal(self.intimacy, HOMUNCULUS.intimacyStart);
    assert.ok(self.summoned && !self.dead && self.hp === self.maxHp);
    assert.ok(homunEntity(ok.world));
  });

  it("changer d'espèce : repart du niveau 1", () => {
    const { world, p } = setup();
    world.homunCreate(p.id, "eir");
    p.data.homun!.level = 15;
    assert.equal(world.homunCreate(p.id, "glod"), "ok");
    assert.equal(p.data.homun!.level, 1);
    assert.equal(p.data.homun!.species, "glod");
  });

  it("absent hors de l'Alchimiste, revient avec lui", () => {
    const { world, p } = setup();
    world.homunCreate(p.id, "mokkur");
    p.data.job = "smith";
    world.step();
    assert.equal(homunEntity(world), undefined);
    p.data.job = "alchemist";
    world.step();
    assert.ok(homunEntity(world));
  });
});

describe("homoncule : faim, XP, compétences", () => {
  it("faim : une par minute ; il mange seul l'aliment de son espèce sous le seuil (faim et intimité)", () => {
    const { world, p } = setup();
    world.homunCreate(p.id, "hrafn");
    const h = p.data.homun!;
    addItems(p.data, [createItem("rowan_berries", { quantity: 2 }), createItem("honeycomb", { quantity: 2 })]);
    h.hunger = HOMUNCULUS.feedBelow + 1;
    ticks(world, 20 * 61);
    assert.equal(countItem(p.data, "rowan_berries"), 1);
    assert.equal(countItem(p.data, "honeycomb"), 2);
    assert.equal(h.hunger, HOMUNCULUS.feedBelow + HOMUNCULUS.feedAmount);
    assert.equal(h.intimacy, HOMUNCULUS.intimacyStart + HOMUNCULUS.intimacyPerFeed);
  });

  it("affamé sans aliment : l'intimité baisse, il ne s'enfuit pas", () => {
    const { world, p } = setup();
    world.homunCreate(p.id, "hrafn");
    const h = p.data.homun!;
    h.hunger = 0;
    ticks(world, 20 * 61);
    assert.equal(h.intimacy, HOMUNCULUS.intimacyStart - HOMUNCULUS.intimacyStarvingPerMinute);
    assert.ok(homunEntity(world));
  });

  it("aliment donné à la main ; refusé pour une autre espèce", () => {
    const { world, p } = setup();
    world.homunCreate(p.id, "eir");
    addItems(p.data, [createItem("honeycomb"), createItem("clay_loaf")]);
    const right = p.data.inventory.find((i) => i.def === "honeycomb")!.uid;
    const wrong = p.data.inventory.find((i) => i.def === "clay_loaf")!.uid;
    assert.equal(world.useItem(p.id, wrong), "invalid_item");
    assert.equal(world.useItem(p.id, right), "ok");
  });

  it("XP : part de l'XP du maître ; un point de compétence tous les 3 niveaux, réparti à la main", () => {
    const { world, p } = setup();
    world.homunCreate(p.id, "hrafn");
    const h = p.data.homun!;
    world.grantXp(p, (homunXpToNext(1) * 100) / HOMUNCULUS.xpSharePct);
    assert.equal(h.level, 2);
    assert.equal(world.homunLearn(p.id, "hrafn_moon"), "not_enough_points");
    h.level = 3;
    assert.equal(world.homunLearn(p.id, "eir_hands"), "invalid_skill");
    assert.equal(world.homunLearn(p.id, "hrafn_flit"), "not_unlocked");
    assert.equal(world.homunLearn(p.id, "hrafn_moon"), "ok");
    assert.equal(homunSkillPoints(h), 0);
    // Ultime : forme évoluée exigée.
    h.level = 30;
    assert.equal(world.homunLearn(p.id, "hrafn_dive"), "not_unlocked");
  });

  it("table d'XP de Ragnarok divisée, niveaux enchaînés", () => {
    const h = newHomun("glod");
    const levels = addHomunXp(h, homunXpToNext(1) + homunXpToNext(2) + 1);
    assert.deepEqual(levels, [2, 3]);
    assert.equal(h.xp, 1);
  });

  it("croissance : stats de l'espèce, plus fortes en montant et à l'évolution", () => {
    const lv1 = homunStats({ species: "mokkur", level: 1, evolved: false, skills: {} });
    const lv30 = homunStats({ species: "mokkur", level: 30, evolved: false, skills: {} });
    const evo = homunStats({ species: "mokkur", level: 30, evolved: true, skills: {} });
    assert.equal(lv1.maxHp, 320);
    assert.ok(lv30.maxHp > lv1.maxHp && evo.maxHp > lv30.maxHp && evo.atk >= lv30.atk);
    assert.ok(homunStats({ species: "mokkur", level: 30, evolved: false, skills: { mokkur_skin: 5 } }).maxHp > lv30.maxHp);
  });
});

describe("homoncule : combat, mort, résurrection, évolution", () => {
  it("frappe la cible de son maître ; le monstre libre se retourne contre lui", () => {
    const { world, p } = setup(undefined, true);
    world.homunCreate(p.id, "hrafn");
    const m = world.allMonsters()[0] as Monster;
    world.setFocus(p.id, m.id);
    ticks(world, 20 * 5);
    const hits = world.drainEvents().filter((e) => e.kind === "damage" && e.source === `h-${p.id}`);
    assert.ok(hits.length > 0, "l'homoncule frappe");
  });

  it("mort : intimité perdue, retiré du monde ; Résurrection le ramène (l'auto-combat la lance seul)", () => {
    const { world, p } = setup();
    world.homunCreate(p.id, "glod");
    const h = p.data.homun!;
    const w = world as unknown as { homuns: Map<string, unknown>; damageHomun(o: unknown, h: unknown, a: number, s: string): void };
    w.damageHomun(p, w.homuns.get(p.id), 1_000_000, "m1");
    assert.ok(h.dead);
    assert.equal(h.intimacy, HOMUNCULUS.intimacyStart - HOMUNCULUS.intimacyPerDeath);
    assert.equal(homunEntity(world), undefined);
    assert.equal(world.useSkill(p.id, "mokkurkalfi_call", null), "conditions");
    world.setAutoEnabled(p.id, true);
    ticks(world, 20 * 3);
    assert.ok(!h.dead, "ramené par l'auto-combat");
    assert.equal(h.hp, Math.floor(homunStats(h).maxHp));
    assert.ok(homunEntity(world));
  });

  it("évolution : intimité et Pierre d'éveil ; nom de la forme évoluée", () => {
    const { world, p } = setup();
    world.homunCreate(p.id, "eir");
    const h = p.data.homun!;
    assert.equal(world.homunEvolve(p.id), "conditions");
    h.intimacy = HOMUNCULUS.evolveIntimacy;
    assert.equal(world.homunEvolve(p.id), "not_enough_materials");
    addItems(p.data, [createItem("awakening_stone")]);
    assert.equal(world.homunEvolve(p.id), "ok");
    assert.equal(world.selfState(p, 0).homun!.name, "Eirvættr");
    assert.equal(countItem(p.data, "awakening_stone"), 0);
  });

  it("Pierre d'éveil : un composant de chaque boss et 2 000 ◉, réussite assurée", () => {
    const { world, p } = setup();
    addItems(p.data, [createItem("boss_core_z1"), createItem("boss_core_z2"), createItem("boss_core_z3")]);
    assert.equal(world.craft(p.id, "awakening_stone", 0), "ok");
    assert.equal(countItem(p.data, "awakening_stone"), 1);
    assert.equal(world.recipesFor(p.id).find((r) => r.id === "awakening_stone")!.baseChance, 100);
  });
});

describe("homoncule : sauvegarde et protocole", () => {
  it("relecture : champs bornés, compétences d'une autre espèce ou en trop retirées", () => {
    const h = parseHomun({ species: "hrafn", level: 6, intimacy: 5000, hunger: -3, skills: { hrafn_moon: 2, eir_hands: 1 } })!;
    assert.equal(h.intimacy, HOMUNCULUS.intimacyMax);
    assert.equal(h.hunger, 0);
    assert.deepEqual(h.skills, { hrafn_moon: 2 });
    assert.deepEqual(parseHomun({ species: "hrafn", level: 3, skills: { hrafn_moon: 5 } })!.skills, {});
    assert.equal(parseHomun({ species: "dragon" }), undefined);
  });

  it("messages validés", () => {
    const ok = parseClientMessage(JSON.stringify({ t: "homun_create", species: "glod" }));
    assert.ok(ok.ok && ok.msg.t === "homun_create");
    assert.ok(!parseClientMessage(JSON.stringify({ t: "homun_create", species: "x" })).ok);
    assert.ok(parseClientMessage(JSON.stringify({ t: "homun_learn", skill: "glod_caprice" })).ok);
    assert.ok(parseClientMessage(JSON.stringify({ t: "homun_evolve" })).ok);
  });
});
