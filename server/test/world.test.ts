import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LIMITS, type Role } from "../../shared/protocol.ts";
import { PLAYER_SPEED, stepMovement, TICK_SECONDS } from "../../shared/simulation.ts";
import { createItem, newCharacterData } from "../src/character.ts";
import { MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { xpToNext } from "../src/content/progression.ts";
import { World, type Monster } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";

// Salle ouverte : joueur en (1.5, 1.5), un vættelin en (4.5, 1.5), un grisgivre en (9.5, 4.5).
// Un mur en x = 6 sur les lignes 1 à 3, ouvert en bas.
const MAP = [
  "############",
  "#P..w.#....#",
  "#.....#....#",
  "#.....#....#",
  "#........b.#",
  "############",
];
const SPAWNS = { w: "moss_wight", b: "rime_boar" };
const zone = zoneFromMap("t", "Test", MAP, SPAWNS);

function setup(options: { role?: Role; rng?: () => number; monsters?: boolean } = {}) {
  // Aléa fixe à 0,1 : les monstres restent immobiles (pause d'errance) et rien n'est lâché
  // sauf les entrées de chance > 0,1.
  const world = new World(zone, { rng: options.rng ?? (() => 0.1), spawnMonsters: options.monsters ?? true });
  const p = addPlayer(world, 1, options.role ?? "striker");
  const [wight, boar] = world.allMonsters() as [Monster, Monster];
  return { world, p, wight, boar };
}

function addPlayer(world: World, id: number, role: Role = "striker") {
  return world.addPlayer({ characterId: id, name: `J${id}`, data: newCharacterData("t", zone.playerSpawn, role) });
}

function ticks(world: World, n: number) {
  for (let i = 0; i < n; i++) world.step();
}

describe("file des move et ackSeq", () => {
  it("un move = un tick, consommé dans l'ordre ; ackSeq = dernier move appliqué", () => {
    const { world, p } = setup({ monsters: false });
    p.pos = { x: 1.5, y: 2.5 };
    world.queueMove(p.id, 1, { x: 1, y: 0 });
    world.queueMove(p.id, 2, { x: 1, y: 0 });
    world.queueMove(p.id, 3, { x: 0, y: 0 });
    assert.equal(p.ackSeq, 0);
    world.step();
    assert.equal(p.ackSeq, 1);
    assert.ok(Math.abs(p.pos.x - (1.5 + PLAYER_SPEED * TICK_SECONDS)) < 1e-9);
    world.step();
    world.step();
    assert.equal(p.ackSeq, 3);
    const x = p.pos.x;
    ticks(world, 5);
    assert.equal(p.pos.x, x, "file vide : le joueur ne bouge pas de lui-même");
    assert.equal(p.ackSeq, 3);
  });

  it("même résultat que la simulation partagée (prédiction du client)", () => {
    const { world, p } = setup({ monsters: false });
    const dirs = [
      { x: 1, y: 0 },
      { x: 0.6, y: 0.8 },
      { x: 0, y: -1 },
      { x: -0.7071, y: 0.7071 },
    ];
    let expected = { ...p.pos };
    let seq = 0;
    for (let i = 0; i < 40; i++) {
      const dir = dirs[i % dirs.length]!;
      world.queueMove(p.id, ++seq, dir);
      world.step();
      expected = stepMovement(zone.info, expected, dir);
      assert.deepEqual(p.pos, expected);
    }
  });

  it("ignore un seq inférieur ou égal au dernier reçu", () => {
    const { world, p } = setup({ monsters: false });
    world.queueMove(p.id, 5, { x: 1, y: 0 });
    world.queueMove(p.id, 4, { x: -1, y: 0 });
    world.queueMove(p.id, 5, { x: -1, y: 0 });
    assert.equal(p.moveQueue.length, 1);
    ticks(world, 2);
    assert.equal(p.ackSeq, 5);
  });

  it("file pleine : les plus anciens sont jetés", () => {
    const { world, p } = setup({ monsters: false });
    p.pos = { x: 1.5, y: 4.5 };
    const n = LIMITS.moveQueueMax + 5;
    for (let s = 1; s <= n; s++) world.queueMove(p.id, s, { x: 1, y: 0 });
    assert.equal(p.moveQueue.length, LIMITS.moveQueueMax);
    assert.equal(p.moveQueue[0]!.seq, 6);
    ticks(world, n);
    assert.equal(p.ackSeq, n);
    assert.ok(Math.abs(p.pos.x - (1.5 + LIMITS.moveQueueMax * PLAYER_SPEED * TICK_SECONDS)) < 1e-9);
  });

  it("move reçu pendant la mort : acquitté sans effet", () => {
    const { world, p } = setup({ monsters: false });
    p.hp = 0;
    p.respawnAt = world.time + 10;
    const pos = { ...p.pos };
    world.queueMove(p.id, 1, { x: 1, y: 0 });
    world.step();
    assert.equal(p.ackSeq, 1);
    assert.deepEqual(p.pos, pos);
  });
});

describe("move_to", () => {
  it("rejoint le point en contournant le mur", () => {
    const { world, p } = setup({ monsters: false });
    assert.equal(world.moveTo(p.id, { x: 8.5, y: 1.5 }), "ok");
    ticks(world, 20 * 8);
    assert.ok(Math.hypot(p.pos.x - 8.5, p.pos.y - 1.5) < 1e-6, `pos = ${JSON.stringify(p.pos)}`);
    assert.equal(p.moveToPath, null);
  });

  it("annulé par un move non nul", () => {
    const { world, p } = setup({ monsters: false });
    world.moveTo(p.id, { x: 8.5, y: 1.5 });
    ticks(world, 5);
    world.queueMove(p.id, 1, { x: 0, y: 1 });
    world.step();
    assert.equal(p.moveToPath, null);
    const pos = { ...p.pos };
    ticks(world, 10);
    assert.deepEqual(p.pos, pos);
  });

  it("refus : point bloqué, hors zone, ou joueur mort", () => {
    const { world, p } = setup({ monsters: false });
    assert.equal(world.moveTo(p.id, { x: 6.5, y: 1.5 }), "unreachable");
    assert.equal(world.moveTo(p.id, { x: -3, y: 1 }), "unreachable");
    p.respawnAt = world.time + 5;
    assert.equal(world.moveTo(p.id, { x: 2.5, y: 2.5 }), "dead");
  });
});

describe("compétences", () => {
  it("lance une compétence à portée : dégâts, attribution, recharge", () => {
    const { world, p, wight } = setup();
    assert.equal(world.useSkill(p.id, "ash_arrow", wight.id), "ok");
    assert.ok(wight.hp < wight.maxHp);
    assert.equal(wight.taggedBy, p.id);
    const events = world.drainEvents();
    assert.deepEqual(events[0], { t: "event", kind: "skill", source: p.id, target: wight.id, skill: "ash_arrow" });
    assert.equal(events[1]!.kind, "damage");
    assert.equal(world.useSkill(p.id, "ash_arrow", wight.id), "cooldown");
    assert.ok(world.selfState(p, 1000).cooldownsUntil.ash_arrow! > 1000);
  });

  it("refus : rôle, niveau, cible, portée, mort", () => {
    const { world, p, wight, boar } = setup();
    assert.equal(world.useSkill(p.id, "shield_bash", wight.id), "not_unlocked", "compétence d'un autre rôle");
    assert.equal(world.useSkill(p.id, "mist_piercer", wight.id), "not_unlocked", "niveau insuffisant");
    assert.equal(world.useSkill(p.id, "inconnue", wight.id), "not_unlocked");
    assert.equal(world.useSkill(p.id, "ash_arrow", "m999"), "invalid_target");
    assert.equal(world.useSkill(p.id, "ash_arrow", null), "invalid_target");
    assert.equal(world.useSkill(p.id, "ash_arrow", p.id), "invalid_target", "pas de PvP");
    assert.equal(world.useSkill(p.id, "ash_arrow", boar.id), "out_of_range");
    p.respawnAt = world.time + 5;
    assert.equal(world.useSkill(p.id, "ash_arrow", wight.id), "dead");
  });

  it("soin et renfort du soutien, sur soi ou un allié", () => {
    const { world, p } = setup({ role: "support", monsters: false });
    world.grantXp(p, xpToNext(1) + xpToNext(2) + xpToNext(3) + xpToNext(4));
    const ally = addPlayer(world, 2, "guardian");
    ally.hp = 50;
    assert.equal(world.useSkill(p.id, "eir_breath", ally.id), "ok");
    assert.ok(ally.hp > 50);
    ticks(world, 20);
    const def = world.effectiveStats(p).defense;
    assert.equal(world.useSkill(p.id, "warding_rune", null), "ok");
    assert.ok(world.effectiveStats(p).defense > def);
    ticks(world, 20 * 13);
    assert.equal(world.effectiveStats(p).defense, def, "le renfort expire");
  });
});

describe("combat automatique", () => {
  it("choisit le monstre autorisé le plus proche, puis respecte le filtre de types", () => {
    const { world, p, wight, boar } = setup();
    world.setAutoEnabled(p.id, true);
    assert.equal(world.chooseTarget(p)?.id, wight.id);
    world.setAutoConfig(p.id, { skillOrder: [], targets: ["rime_boar"], potionBelowPct: null });
    assert.equal(world.chooseTarget(p)?.id, boar.id);
    world.setAutoConfig(p.id, { skillOrder: [], targets: ["iron_wolf"], potionBelowPct: null });
    assert.equal(world.chooseTarget(p), null);
  });

  it("ignore un monstre attribué à un autre joueur, sauf en focus", () => {
    const { world, p, wight, boar } = setup();
    const other = addPlayer(world, 2);
    assert.equal(world.useSkill(other.id, "ash_arrow", wight.id), "ok");
    assert.equal(wight.taggedBy, other.id);
    assert.equal(world.chooseTarget(p)?.id, boar.id);
    assert.equal(world.setFocus(p.id, wight.id), "ok");
    assert.equal(world.chooseTarget(p)?.id, wight.id, "le focus passe avant tout");
    assert.equal(world.setFocus(p.id, "m999"), "invalid_target");
    assert.equal(world.setFocus(p.id, null), "ok");
    assert.equal(world.chooseTarget(p)?.id, boar.id);
  });

  it("s'approche par le chemin, tire à portée, tue et gagne XP et butin sans autre commande", () => {
    const { world, p, boar } = setup({ rng: () => 0.01 });
    world.setAutoEnabled(p.id, true);
    world.setAutoConfig(p.id, { skillOrder: [], targets: ["rime_boar"], potionBelowPct: null });
    let killed = false;
    for (let i = 0; i < 20 * 60 && !killed; i++) {
      world.step();
      killed = world.drainEvents().some((e) => e.kind === "death" && e.target === boar.id);
    }
    assert.ok(killed, "le grisgivre est tué");
    assert.ok(p.data.xp > 0 || p.data.level > 1, "XP gagnée");
    const loot = world.drainOutbox();
    assert.equal(loot.length, 1);
    assert.equal(loot[0]!.to, p.id);
    assert.ok(loot[0]!.msg.items.length > 0);
    assert.ok(p.inventoryDirty && p.selfDirty);
  });

  it("un move non nul suspend l'auto ; un move nul le relance aussitôt", () => {
    const { world, p, wight } = setup();
    world.setAutoEnabled(p.id, true);
    world.queueMove(p.id, 1, { x: 0, y: 1 });
    world.step();
    world.drainEvents();
    // Le vættelin est à portée, mais le joueur bouge à la main : pas de tir.
    world.queueMove(p.id, 2, { x: 0, y: 1 });
    world.step();
    assert.ok(!world.drainEvents().some((e) => e.kind === "skill"));
    assert.equal(wight.hp, wight.maxHp);
    world.queueMove(p.id, 3, { x: 0, y: 0 });
    world.step();
    assert.ok(world.drainEvents().some((e) => e.kind === "skill" && e.target === wight.id), "reprise dès l'arrêt");
  });

  it("file vide sans move nul : reprise après quelques ticks", () => {
    const { world, p, wight } = setup();
    world.setAutoEnabled(p.id, true);
    world.queueMove(p.id, 1, { x: 0, y: 1 });
    ticks(world, 2);
    assert.equal(wight.hp, wight.maxHp);
    ticks(world, 5);
    assert.ok(wight.hp < wight.maxHp);
  });

  it("use_skill manuel passe avant l'ordre de l'auto", () => {
    const { world, p, wight } = setup({ monsters: true });
    world.grantXp(p, xpToNext(1) + xpToNext(2));
    world.setAutoEnabled(p.id, true);
    world.setAutoConfig(p.id, { skillOrder: ["ash_arrow"], targets: "all", potionBelowPct: null });
    assert.equal(world.useSkill(p.id, "frost_volley", wight.id), "ok");
    world.drainEvents();
    assert.ok(world.autoSkillOrder(p).every((s) => s.id === "ash_arrow"));
  });

  it("le soutien en auto soigne un allié blessé", () => {
    const { world, p } = setup({ role: "support", monsters: false });
    world.grantXp(p, xpToNext(1) + xpToNext(2));
    const ally = addPlayer(world, 2);
    ally.hp = 20;
    ally.lastDamagedAt = world.time + 100; // pas de régénération pendant le test
    world.setAutoEnabled(p.id, true);
    world.step();
    assert.ok(world.drainEvents().some((e) => e.kind === "heal" && e.target === ally.id));
  });
});

describe("attribution, XP et butin", () => {
  it("XP et butin au premier frappeur, même si un autre achève le monstre", () => {
    const { world, p, wight } = setup({ rng: () => 0.01 });
    const other = addPlayer(world, 2);
    world.useSkill(p.id, "ash_arrow", wight.id);
    wight.hp = 1;
    world.useSkill(other.id, "ash_arrow", wight.id);
    assert.equal(wight.respawnAt !== null, true);
    assert.ok(p.data.xp > 0);
    assert.equal(other.data.xp, 0);
    const out = world.drainOutbox();
    assert.deepEqual(out.map((o) => o.to), [p.id]);
    assert.ok(p.data.inventory.length > 0);
    assert.equal(other.data.inventory.length, 0);
  });

  it("le monstre riposte contre son agresseur puis abandonne à sa mort (PV rendus, attribution levée)", () => {
    const { world, p, wight } = setup();
    p.pos = { x: 3.5, y: 1.5 };
    world.useSkill(p.id, "ash_arrow", wight.id);
    p.hp = 1;
    ticks(world, 40);
    assert.ok(p.respawnAt !== null, "le joueur est mort");
    assert.equal(wight.taggedBy, null);
    assert.equal(wight.hp, wight.maxHp);
    assert.equal(wight.aggroTarget, null);
    ticks(world, 20 * 6);
    assert.equal(p.respawnAt, null, "réapparition");
    assert.deepEqual(p.pos, zone.playerSpawn);
  });

  it("un joueur qui quitte la zone libère ses monstres", () => {
    const { world, p, wight } = setup();
    world.useSkill(p.id, "ash_arrow", wight.id);
    world.removePlayer(p.id);
    assert.equal(wight.taggedBy, null);
  });

  it("level_up : événement, PV rendus, points gagnés, stats en hausse", () => {
    const { world, p } = setup({ monsters: false });
    p.hp = 10;
    const before = world.effectiveStats(p);
    world.grantXp(p, xpToNext(1));
    const ev = world.drainEvents();
    assert.deepEqual(ev, [{ t: "event", kind: "level_up", target: p.id, level: 2 }]);
    assert.equal(p.hp, world.effectiveStats(p).maxHp);
    assert.ok(world.effectiveStats(p).maxHp > before.maxHp);
    assert.equal(world.selfState(p, 0).unspentPoints, 3);
  });

  it("l'XP baisse sur un monstre trop faible", () => {
    const { world, p, wight } = setup();
    world.grantXp(p, xpToNext(1) + xpToNext(2) + xpToNext(3) + xpToNext(4) + xpToNext(5) + xpToNext(6));
    const xp = p.data.xp;
    world.useSkill(p.id, "ash_arrow", wight.id);
    wight.hp = 1;
    ticks(world, 20);
    world.useSkill(p.id, "ash_arrow", wight.id);
    const gained = p.data.xp - xp;
    assert.ok(gained > 0 && gained < MONSTER_TYPES_BY_ID.get("moss_wight")!.xp);
  });

  it("équiper par la simulation : stats, self, inventory, instantané", () => {
    const { world, p } = setup({ monsters: false });
    const item = createItem("rime_tunic", { rarity: "common", rng: () => 0 });
    p.data.inventory.push(item);
    assert.equal(world.equipItem(p.id, item.uid), "ok");
    assert.ok(p.selfDirty && p.inventoryDirty);
    const me = world.snapshot().find((e) => e.id === p.id)!;
    assert.equal(me.maxHp, world.effectiveStats(p).maxHp);
    assert.equal(world.selfState(p, 0).equipment.body?.uid, item.uid);
    assert.equal(world.equipItem(p.id, item.uid), "invalid_item");
    assert.equal(world.unequipItem(p.id, "body"), "ok");
    assert.equal(world.unequipItem(p.id, "body"), "invalid_item");
    assert.equal(world.assignPoints(p.id, "attack", 1), "not_enough_points");
  });

  it("instantané : niveau, type, attribution et rôle", () => {
    const { world, p, wight } = setup();
    world.useSkill(p.id, "ash_arrow", wight.id);
    const snap = world.snapshot();
    const m = snap.find((e) => e.id === wight.id)!;
    assert.equal(m.monsterType, "moss_wight");
    assert.equal(m.level, 2);
    assert.equal(m.taggedBy, p.id);
    const me = snap.find((e) => e.id === p.id)!;
    assert.equal(me.role, "striker");
    assert.equal(me.level, 1);
  });
});
