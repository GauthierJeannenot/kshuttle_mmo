/**
 * Décisions de Gauthier sur les 12 évolutions (18/12/2026) : Défi de Týr en zone, Rage de Módi unique, Galdr
 * spontané, Fièvre de la forge pour la mêlée du groupe, auto-combat caché, Vargr affaiblisseur, Völva de combat.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { baseClassOf, isEvolution, MAX_JOB_LEVEL, TRAPS, type Evolution, type Job } from "../../shared/protocol.ts";
import { createItem, newCharacterData, normalizeBars } from "../src/character.ts";
import { SKILLS_BY_ID, treeOf } from "../src/content/skills.ts";
import { parseSkills } from "../src/persistence.ts";
import { World, type Monster, type Player } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";
import { evolveForTest } from "./evolve-helper.ts";

const MAP = ["############", "#P..ww.....#", "#....w.....#", "#..........#", "############"];
const zone = zoneFromMap("t", "Test", MAP, { w: "moss_wight" });

function addPlayer(world: World, id: number, job: Job, skills: Record<string, number>, weapon?: string): Player {
  const data = newCharacterData("t", zone.playerSpawn, baseClassOf(job));
  if (isEvolution(job)) {
    data.jobs[baseClassOf(job)] = { level: MAX_JOB_LEVEL, xp: 0 };
    evolveForTest(data, job as Evolution);
  }
  for (const [skill, lv] of Object.entries(skills)) data.skills[treeOf(SKILLS_BY_ID.get(skill)!, job)!][skill] = lv;
  Object.assign(data.autoCombat.config, normalizeBars(Object.keys(skills), []));
  data.equipment.weapon = createItem(weapon ?? "hand_axe");
  return world.addPlayer({ characterId: id, name: `J${id}`, data });
}

function setup(job: Job, skills: Record<string, number>, weapon?: string) {
  const world = new World(zone, { rng: () => 0.1, partyOf: (id) => (["p1", "p2"].includes(id) ? ["p1", "p2"] : null) });
  const p = addPlayer(world, 1, job, skills, weapon);
  const monsters = world.allMonsters() as Monster[];
  for (const m of monsters) m.hp = m.maxHp = 1_000_000;
  return { world, p, monsters };
}

function ticks(world: World, n: number) {
  for (let i = 0; i < n; i++) world.step();
}

describe("évolutions : décisions du 18/12/2026", () => {
  it("Défi de Týr provoque tous les monstres autour de la cible", () => {
    const { world, p, monsters } = setup("bulwark", { tyr_challenge: 1 }, "rime_pike");
    const [a, b, c] = monsters as [Monster, Monster, Monster];
    a.pos = { x: 5.5, y: 2.5 };
    b.pos = { x: 7.5, y: 2.5 };
    c.pos = { x: 5.5, y: 3.5 };
    assert.equal(world.useSkill(p.id, "tyr_challenge", a.id), "ok");
    for (const m of [a, b, c]) assert.equal(m.aggroTarget, p.id);
  });

  it("Rage de Módi = Two-Hand Quicken : épée à deux mains seulement (Ragnarok strict, 19/12) ; la Vigueur de Thor est rendue", () => {
    assert.equal(SKILLS_BY_ID.get("thor_vigor"), undefined);
    const { world, p } = setup("thunder", { modi_rage: 1 }, "black_iron_greatsword");
    assert.equal(world.useSkill(p.id, "modi_rage", null), "ok");
    assert.ok(p.buffs.some((b) => b.skill === "modi_rage" && b.stat === "aspdPct"));
    for (const weapon of ["rime_axe", "cairn_flail", "ash_blade"]) {
      const { world, p } = setup("thunder", { modi_rage: 1 }, weapon);
      assert.equal(world.useSkill(p.id, "modi_rage", null), "wrong_weapon", weapon);
    }
    // Un Fils du tonnerre sauvegardé avec l'ancienne compétence garde le reste de son arbre.
    const jobs = { guardian: { level: MAX_JOB_LEVEL, xp: 0 }, thunder: { level: MAX_JOB_LEVEL, xp: 0 } };
    const skills = parseSkills({ base: { twohand_mastery: 1, blade_mastery: 1 }, evolution: { modi_rage: 10, thor_vigor: 10 } }, "thunder", jobs);
    assert.deepEqual(skills.evolution, { modi_rage: 10 });
  });

  it("Galdr spontané : 30 % au niveau 10, la rune part à son niveau appris", () => {
    const proc = SKILLS_BY_ID.get("auto_galdr")!.levels[9]!.passives[0]!;
    assert.ok(proc.kind === "proc" && proc.chancePct === 30 && proc.maxLevel === undefined);
    const { world, p, monsters } = setup("vitki", { auto_galdr: 10, kenaz_rune: 7 }, "rune_codex");
    const m = monsters[0]!;
    m.pos = { x: p.pos.x + 1, y: p.pos.y };
    world.drainEvents();
    assert.equal(world.useSkill(p.id, "attack", m.id), "ok");
    const bolts = world.drainEvents().filter((e) => e.kind === "damage" && e.skill === "kenaz_rune" && e.target === m.id);
    assert.equal(bolts.length, 7, "7 traits au niveau 7");
  });

  it("Fièvre de la forge : le groupe en profite avec toute arme de mêlée", () => {
    const { world, p } = setup("smith", { forge_fever: 1 });
    const thief = addPlayer(world, 2, "thief", {}, "rime_dirk");
    assert.equal(world.useSkill(p.id, "forge_fever", null), "ok");
    const own = p.buffs.find((b) => b.skill === "forge_fever")!;
    const party = thief.buffs.find((b) => b.skill === "forge_fever")!;
    assert.equal(own.amount, 15);
    assert.ok(!own.weapons!.includes("dagger"), "le forgeron lui-même : haches et masses");
    assert.equal(party.amount, 25);
    assert.ok(party.weapons!.includes("dagger") && !party.weapons!.includes("bow") && !party.weapons!.includes("instrument"));
  });

  it("auto-combat : la Lame d'ombre se cache entre deux combats, pas en plein combat", () => {
    const { world, p, monsters } = setup("shadowblade", { cloaking: 1, hide: 2 }, "barrow_katar");
    p.data.autoCombat.config.skillOrder = ["cloaking"];
    for (const m of monsters) m.pos = { x: 9.5, y: 3.5 };
    world.setAutoEnabled(p.id, true);
    ticks(world, 5);
    assert.ok(p.hiddenUntil > world.time && p.hiddenMove, "cachée en marchant vers sa cible");
    // Engagée par un monstre, elle ne se recache pas.
    p.hiddenUntil = 0;
    monsters[0]!.aggroTarget = p.id;
    ticks(world, 60);
    assert.ok(p.hiddenUntil <= world.time, "pas de cachette en combat");
  });

  it("Vargr affaiblisseur : Désarmement en zone autour de la cible", () => {
    const { world, p, monsters } = setup("vargr", { disarm: 1 }, "rime_dirk");
    const [a, b] = monsters as [Monster, Monster];
    a.pos = { x: p.pos.x + 1, y: p.pos.y };
    b.pos = { x: p.pos.x + 2, y: p.pos.y };
    assert.equal(world.useSkill(p.id, "disarm", a.id), "ok");
    for (const m of [a, b]) assert.ok(m.debuffs.some((d) => d.skill === "disarm" && d.stat === "attack"));
  });

  it("piège au sol : posé sur le chemin du monstre, déclenché quand il passe dessus", () => {
    const { world, p, monsters } = setup("hunter", { ember_trap: 1 }, "ash_bow");
    const m = monsters[0]!;
    m.pos = { x: p.pos.x + 4, y: p.pos.y };
    world.drainEvents();
    assert.equal(world.useSkill(p.id, "ember_trap", m.id), "ok");
    const trap = world.snapshot().find((e) => e.kind === "trap")!;
    assert.ok(trap && trap.owner === p.id && trap.trapSkill === "ember_trap");
    assert.ok(Math.abs(trap.pos.x - (m.pos.x - TRAPS.distanceFromTarget)) < 0.01, "devant le monstre, vers le joueur");
    ticks(world, 2);
    assert.equal(world.drainEvents().filter((e) => e.kind === "damage" && e.target === m.id).length, 0, "rien tant qu'il n'y passe pas");
    m.pos = { ...trap.pos };
    ticks(world, 1);
    assert.ok(world.drainEvents().some((e) => e.kind === "damage" && e.target === m.id && e.skill === "ember_trap"), "déclenché");
    assert.equal(world.snapshot().filter((e) => e.kind === "trap").length, 0, "consommé");
  });

  it("pièges : trois au plus par joueur, le plus ancien disparaît", () => {
    const { world, p, monsters } = setup("hunter", { ember_trap: 1 }, "ash_bow");
    const m = monsters[0]!;
    m.pos = { x: p.pos.x + 4, y: p.pos.y };
    for (let i = 0; i < TRAPS.maxPerPlayer + 1; i++) {
      p.cooldowns.clear();
      p.globalCooldownUntil = 0;
      assert.equal(world.useSkill(p.id, "ember_trap", m.id), "ok");
      ticks(world, 1);
    }
    assert.equal(world.snapshot().filter((e) => e.kind === "trap").length, TRAPS.maxPerPlayer);
  });

  it("auto-combat : le piège est posé devant le monstre qui arrive", () => {
    const { world, p, monsters } = setup("hunter", { ember_trap: 1 }, "ash_bow");
    p.data.autoCombat.config.skillOrder = ["ember_trap"];
    const m = monsters[0]!;
    m.aggroTarget = p.id;
    m.nextAttackAt = Infinity;
    m.pos = { x: p.pos.x + 1, y: p.pos.y };
    world.setAutoEnabled(p.id, true);
    ticks(world, 3);
    assert.equal(world.snapshot().filter((e) => e.kind === "trap").length, 0, "pas sur un monstre déjà au contact");
    m.pos = { x: p.pos.x + 4, y: p.pos.y };
    m.aggroTarget = p.id;
    ticks(world, 3);
    assert.equal(world.snapshot().filter((e) => e.kind === "trap").length, 1);
  });
});

