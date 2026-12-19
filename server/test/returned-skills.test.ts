/**
 * Les six compétences de Ragnarok remises (contrat 2.25, choix de Gauthier des 18 et 19/12/2026), sans PM :
 * Turn Undead, Spell Breaker, Magic Rod, Safety Wall, Fire Wall et Land Protector (vraies zones au sol).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { baseClassOf, isEvolution, MAX_JOB_LEVEL, SERVER_TICK_HZ, type Evolution, type Job } from "../../shared/protocol.ts";
import { createItem, newCharacterData, normalizeBars } from "../src/character.ts";
import { MONSTER_TYPES } from "../src/content/monsters.ts";
import { SKILLS_BY_ID, treeOf } from "../src/content/skills.ts";
import { World, type Monster, type Player } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";
import { evolveForTest } from "./evolve-helper.ts";

const MAP = ["##############", "#....h.w.....#", "#............#", "#P...........#", "#............#", "#............#", "##############"];
const zone = zoneFromMap("t", "Test", MAP, { h: "cairn_haugbui", w: "moss_wight" });

function addPlayer(world: World, id: number, job: Job, skills: Record<string, number>, weapon = "seidr_wand"): Player {
  const data = newCharacterData("t", zone.playerSpawn, baseClassOf(job));
  if (isEvolution(job)) {
    data.jobs[baseClassOf(job)] = { level: MAX_JOB_LEVEL, xp: 0 };
    evolveForTest(data, job as Evolution);
  }
  data.level = 30;
  data.attributes.int = 60;
  data.attributes.dex = 60;
  for (const [skill, lv] of Object.entries(skills)) data.skills[treeOf(SKILLS_BY_ID.get(skill)!, job)!][skill] = lv;
  Object.assign(data.autoCombat.config, normalizeBars(Object.keys(skills), []));
  // Chaque test lance ses compétences à la main : pas de riposte automatique (2.24).
  data.autoCombat.config.retaliate = false;
  data.equipment.weapon = createItem(weapon);
  return world.addPlayer({ characterId: id, name: `J${id}`, data });
}

function setup(job: Job, skills: Record<string, number>, rng = () => 0.1) {
  const world = new World(zone, { rng });
  const p = addPlayer(world, 1, job, skills);
  const monsters = world.allMonsters() as Monster[];
  for (const m of monsters) {
    m.hp = m.maxHp = 100_000;
    // Loin du joueur au départ : chaque test les place où il faut.
    m.pos = { x: 12.5, y: 5.5 };
  }
  p.hp = 50_000;
  const undead = monsters.find((m) => m.type.id === "cairn_haugbui")!;
  const other = monsters.find((m) => m.type.id === "moss_wight")!;
  return { world, p, undead, other };
}

/** Accès aux frappes de monstre (privées) pour les tests de défense. */
type StrikeWorld = { strikePlayer(m: Monster, p: Player, skill: unknown, spell?: boolean): void };

function ticks(world: World, seconds: number) {
  for (let i = 0; i < Math.ceil(seconds * SERVER_TICK_HZ); i++) world.step();
}

describe("Turn Undead et Spell Breaker (2.25)", () => {
  it("Turn Undead détruit un mort-vivant d'un coup, et ne touche pas les autres", () => {
    assert.equal(MONSTER_TYPES.find((t) => t.id === "cairn_haugbui")!.element, "undead");
    const { world, p, undead, other } = setup("volva", { draugr_rest: 10 }, () => 0.01);
    undead.pos = { x: p.pos.x + 2, y: p.pos.y };
    other.pos = { x: p.pos.x + 3, y: p.pos.y };
    assert.equal(world.useSkill(p.id, "draugr_rest", undead.id), "ok");
    ticks(world, 1.5);
    assert.ok(undead.respawnAt !== null || undead.hp <= 0, "détruit");
    p.cooldowns.clear();
    p.globalCooldownUntil = 0;
    assert.equal(world.useSkill(p.id, "draugr_rest", other.id), "ok");
    ticks(world, 1.5);
    assert.equal(other.hp, other.maxHp, "sans effet hors mort-vivant");
  });

  it("Spell Breaker interrompt l'incantation et draine 2 % des PV max au niveau 5", () => {
    const { world, p, other } = setup("vitki", { galdr_staff: 1, galdr_breaker: 5 });
    other.pos = { x: p.pos.x + 3, y: p.pos.y };
    other.casting = { skill: other.type.skills[0]!, target: p.id, until: 9999 };
    world.drainEvents();
    assert.equal(world.useSkill(p.id, "galdr_breaker", other.id), "ok");
    ticks(world, 1);
    assert.equal(other.casting, null);
    const events = world.drainEvents();
    assert.ok(events.some((e) => e.kind === "cast_cancel" && e.source === other.id && e.by === p.id));
    assert.equal(other.hp, other.maxHp - 2000);
  });
});

describe("Magic Rod (2.25)", () => {
  it("annule la compétence incantée qui vise le Sage et rend 20 % par niveau de ses dégâts", () => {
    const { world, p, other } = setup("vitki", { galdr_staff: 5 });
    other.pos = { x: p.pos.x + 1, y: p.pos.y };
    p.hp = 100;
    assert.equal(world.useSkill(p.id, "galdr_staff", null), "ok");
    world.drainEvents();
    (world as unknown as StrikeWorld).strikePlayer(other, p, { kind: "attack", ratioPct: 100, hits: 1, element: "water" }, true);
    const events = world.drainEvents();
    assert.ok(events.some((e) => e.kind === "blocked" && e.target === p.id && e.skill === "galdr_staff"));
    assert.ok(!events.some((e) => e.kind === "damage" && e.target === p.id));
    assert.ok(p.hp > 100, "soigné");
    assert.ok(!p.buffs.some((b) => b.flag === "magic_rod"), "consommé");
  });
});

describe("zones au sol (2.25)", () => {
  it("Safety Wall : bloque lv + 1 coups de mêlée sur qui se tient dessus, puis disparaît", () => {
    const { world, p, other } = setup("mage", { aegis_rune: 1 });
    assert.equal(world.useSkill(p.id, "aegis_rune", p.id), "ok");
    ticks(world, 3);
    other.pos = { x: p.pos.x + 1, y: p.pos.y };
    assert.equal(world.snapshot().filter((e) => e.kind === "ground" && e.ground?.type === "safety_wall").length, 1);
    world.drainEvents();
    const hpBefore = p.hp;
    for (let i = 0; i < 2; i++) (world as unknown as StrikeWorld).strikePlayer(other, p, null);
    const events = world.drainEvents();
    assert.equal(events.filter((e) => e.kind === "blocked" && e.skill === "aegis_rune").length, 2);
    assert.equal(p.hp, hpBefore);
    assert.equal(world.snapshot().filter((e) => e.kind === "ground").length, 0, "épuisé");
  });

  it("Fire Wall : trois cases entre le mage et le monstre, qui frappent en feu et repoussent", () => {
    const { world, p, other } = setup("mage", { muspell_wall: 10 });
    other.pos = { x: p.pos.x + 5, y: p.pos.y };
    assert.equal(world.useSkill(p.id, "muspell_wall", other.id), "ok");
    ticks(world, 1);
    const cells = world.snapshot().filter((e) => e.kind === "ground" && e.ground?.type === "fire_wall");
    assert.equal(cells.length, 3);
    world.drainEvents();
    const center = cells[1]!.pos;
    other.pos = { ...center };
    ticks(world, 0.1);
    assert.ok(world.drainEvents().some((e) => e.kind === "damage" && e.target === other.id && e.skill === "muspell_wall"));
    assert.ok(Math.hypot(other.pos.x - center.x, other.pos.y - center.y) > 0.5, "repoussé");
  });

  it("Land Protector : efface les zones au sol et bloque les compétences des monstres", () => {
    const world = new World(zone, { rng: () => 0.1 });
    const mage = addPlayer(world, 1, "mage", { aegis_rune: 10 });
    const sage = addPlayer(world, 2, "vitki", { muspell_land: 3, aegir_flood: 3, kari_gale: 3, yggdrasil_ward: 1 });
    sage.pos = { ...mage.pos };
    assert.equal(world.useSkill(mage.id, "aegis_rune", mage.id), "ok");
    ticks(world, 1.2);
    assert.equal(world.snapshot().filter((e) => e.kind === "ground").length, 1);
    assert.equal(world.useSkill(sage.id, "yggdrasil_ward", null), "ok");
    ticks(world, 5.2);
    const grounds = world.snapshot().filter((e) => e.kind === "ground");
    assert.deepEqual(grounds.map((g) => g.ground?.type), ["land_protector"], "le Safety Wall est effacé");
    // Plus de nouveau mur dans la zone.
    mage.cooldowns.clear();
    mage.globalCooldownUntil = 0;
    assert.equal(world.useSkill(mage.id, "aegis_rune", mage.id), "ok");
    ticks(world, 1.2);
    assert.equal(world.snapshot().filter((e) => e.kind === "ground").length, 1);
    // Un monstre dans la zone ne lance plus de compétence.
    const m = (world.allMonsters() as Monster[])[0]!;
    m.pos = { x: sage.pos.x + 1, y: sage.pos.y };
    assert.equal((world as unknown as { tryMonsterSkill(m: Monster, s: string, t: Player | null): boolean }).tryMonsterSkill(m, "attack", sage), false);
  });
});
