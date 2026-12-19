import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { baseClassOf, isEvolution, attributePointsAt, LIMITS, MAX_JOB_LEVEL, type Evolution, type Job } from "../../shared/protocol.ts";
import { PLAYER_SPEED, stepMovement, TICK_SECONDS } from "../../shared/simulation.ts";
import { createItem, newCharacterData, normalizeBars, STARTER_WEAPON, unspent } from "../src/character.ts";
import { evolveForTest } from "./evolve-helper.ts";
import { SKILLS_BY_ID, treeOf } from "../src/content/skills.ts";
import { botAllocate } from "./sim-helpers.ts";
import { huntInfo } from "../src/content/hunts.ts";
import { MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { xpToNext } from "../src/content/progression.ts";
import { World, type Monster } from "../src/world.ts";
import { config } from "../src/config.ts";
import { zoneFromMap } from "../src/zone.ts";
import { healAmount } from "../src/combat/damage.ts";
import { elementModifier } from "../src/combat/element.ts";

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

function setup(options: { role?: Job; skills?: Record<string, number>; rng?: () => number; monsters?: boolean; party?: boolean } = {}) {
  // Aléa fixe à 0,1 : les monstres restent immobiles (pause d'errance) et rien n'est lâché
  // sauf les entrées de chance > 0,1.
  const world = new World(zone, {
    rng: options.rng ?? (() => 0.1),
    spawnMonsters: options.monsters ?? true,
    // Groupe : les joueurs 1 et 2 ensemble.
    ...(options.party ? { partyOf: (id: string) => (["p1", "p2"].includes(id) ? ["p1", "p2"] : null) } : {}),
  });
  const p = addPlayer(world, 1, options.role ?? "archer", options.skills);
  const [wight, boar] = world.allMonsters() as [Monster, Monster];
  return { world, p, wight, boar };
}

/**
 * Joueur de niveau 1 aux attributs répartis façon Ragnarok, avec l'arme de départ de sa classe et des compétences
 * apprises d'office (Flèche de frêne pour l'archer). Une évolution part de sa classe de départ au métier maximal.
 */
function addPlayer(world: World, id: number, role: Job = "archer", skills: Record<string, number> = { ash_arrow: 1 }) {
  const data = newCharacterData("t", zone.playerSpawn, baseClassOf(role));
  if (isEvolution(role)) {
    data.jobs[baseClassOf(role)] = { level: MAX_JOB_LEVEL, xp: 0 };
    evolveForTest(data, role as Evolution);
  }
  for (const [skill, level] of Object.entries(skills)) data.skills[treeOf(SKILLS_BY_ID.get(skill)!, role)!][skill] = level;
  // Barre unique : les compétences apprises sont posées sur la barre (ou la liste de soutien).
  Object.assign(data.autoCombat.config, normalizeBars(Object.keys(skills), []));
  botAllocate(data);
  const weapon = createItem(STARTER_WEAPON[baseClassOf(role)]);
  data.equipment.weapon = weapon;
  data.hp = Number.MAX_SAFE_INTEGER;
  return world.addPlayer({ characterId: id, name: `J${id}`, data });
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

  it("refus : classe, compétence non apprise, cible, portée, mort", () => {
    const { world, p, wight, boar } = setup();
    assert.equal(world.useSkill(p.id, "shield_bash", wight.id), "not_unlocked", "compétence d'une autre classe");
    assert.equal(world.useSkill(p.id, "frost_volley", wight.id), "not_unlocked", "non apprise");
    assert.equal(world.useSkill(p.id, "inconnue", wight.id), "not_unlocked");
    assert.equal(world.useSkill(p.id, "ash_arrow", "m999"), "invalid_target");
    assert.equal(world.useSkill(p.id, "ash_arrow", p.id), "invalid_target", "pas de PvP");
    assert.equal(world.useSkill(p.id, "ash_arrow", boar.id), "out_of_range");
    // `enemy` sans cible : le monstre autorisé le plus proche à portée (contrat 2.1).
    assert.equal(world.useSkill(p.id, "ash_arrow", null), "ok");
    p.respawnAt = world.time + 5;
    assert.equal(world.useSkill(p.id, "ash_arrow", wight.id), "dead");
  });

  it("soin et renfort du soutien, sur soi ou un allié", () => {
    const { world, p } = setup({ role: "volva", skills: { eir_breath: 1, battle_chant: 1 }, monsters: false });
    const ally = addPlayer(world, 2, "bulwark", {});
    ally.hp = 10;
    assert.equal(world.useSkill(p.id, "eir_breath", ally.id), "ok");
    assert.ok(ally.hp > 10);
    ticks(world, 20 * 2);
    const allyAtk = ally.stats.derived.atk;
    assert.equal(world.useSkill(p.id, "battle_chant", ally.id), "ok");
    assert.deepEqual(world.selfState(ally, 0).buffs.map((b) => [b.stat, b.amount]), [["atk", 5]]);
    assert.equal(ally.stats.derived.atk, allyAtk + 5);
    ticks(world, 20 * 61);
    assert.equal(ally.stats.derived.atk, allyAtk, "le renfort expire");
    assert.equal(ally.buffs.length, 0);
  });
});

describe("combat automatique", () => {
  it("choisit le monstre autorisé le plus proche, puis respecte le filtre de types", () => {
    const { world, p, wight, boar } = setup();
    world.setAutoEnabled(p.id, true);
    assert.equal(world.chooseTarget(p)?.id, wight.id);
    world.setAutoConfig(p.id, { skillOrder: [], supportOrder: [], targets: ["rime_boar"], potionBelowPct: null, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    assert.equal(world.chooseTarget(p)?.id, boar.id);
    world.setAutoConfig(p.id, { skillOrder: [], supportOrder: [], targets: ["iron_wolf"], potionBelowPct: null, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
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
    // Fiche brute de Ragnarok : trop solide pour un niveau 1 en une minute ; on teste l'auto, pas l'équilibrage.
    boar.hp = 30;
    world.setAutoEnabled(p.id, true);
    world.setAutoConfig(p.id, { skillOrder: [], supportOrder: [], targets: ["rime_boar"], potionBelowPct: null, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    let killed = false;
    // Deux minutes : le grisgivre peut tuer le joueur une fois (réapparition en 30 s).
    for (let i = 0; i < 20 * 120 && !killed; i++) {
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
    const { world, p, wight } = setup({ skills: { ash_arrow: 5, frost_volley: 1 } });
    world.setAutoEnabled(p.id, true);
    world.setAutoConfig(p.id, { skillOrder: ["ash_arrow", "frost_volley"], supportOrder: [], targets: "all", potionBelowPct: null, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    assert.equal(world.useSkill(p.id, "frost_volley", wight.id), "ok");
    world.drainEvents();
    assert.deepEqual(world.autoSkillOrder(p).map((s) => s.id), ["ash_arrow", "frost_volley", "attack"], "l'attaque normale ferme l'ordre");
  });

  it("le soutien en auto soigne un allié blessé", () => {
    const { world, p } = setup({ role: "support", skills: { eir_breath: 1 }, monsters: false, party: true });
    const ally = addPlayer(world, 2);
    ally.hp = 20;
    ally.lastDamagedAt = world.time + 100; // pas de régénération pendant le test
    world.setAutoEnabled(p.id, true);
    world.setAutoConfig(p.id, { ...p.data.autoCombat.config, skillOrder: ["eir_breath"] });
    // Souffle d'Eir sur l'allié du groupe blessé.
    ticks(world, 60);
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

  it("lâche un combat vain (cible qui l'attaque et perd moins de futileMinPct % de ses PV par minute), puis chasse ailleurs", () => {
    const { world, p, wight, boar } = setup();
    // Grisgivre increvable pour un niveau 1 : quelques dégâts par minute sur un million de PV.
    boar.maxHp = 1_000_000;
    boar.hp = boar.maxHp;
    world.setAutoEnabled(p.id, true);
    world.setAutoConfig(p.id, { skillOrder: ["ash_arrow"], supportOrder: [], targets: ["rime_boar", "moss_wight"], potionBelowPct: null, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    p.autoTarget = boar.id;
    let dropped = false;
    for (let i = 0; i < 20 * (config.auto.futileWindow + 5) && !dropped; i++) {
      p.hp = p.stats.derived.maxHp; // le joueur tient : on mesure l'auto, pas la survie
      world.step();
      dropped = (p.unreachable.get(boar.id) ?? 0) > world.time;
    }
    assert.ok(dropped, "le grisgivre est lâché");
    assert.equal(boar.aggroTarget, p.id, "il attaque encore");
    world.step();
    assert.notEqual(p.autoTarget, boar.id, "l'auto choisit une autre cible");
    assert.equal(world.chooseTarget(p)?.id, wight.id);
  });

  it("le monstre riposte contre son agresseur puis abandonne à sa mort (attribution levée, PV gardés comme dans Ragnarok)", () => {
    const { world, p, wight } = setup();
    p.pos = { x: 3.5, y: 1.5 };
    world.useSkill(p.id, "ash_arrow", wight.id);
    const hpAfterHit = wight.hp;
    p.hp = 1;
    ticks(world, 40);
    assert.ok(p.respawnAt !== null, "le joueur est mort");
    assert.equal(wight.taggedBy, null);
    assert.ok(wight.hp <= hpAfterHit && wight.hp < wight.maxHp, "pas de soin à l'abandon");
    assert.equal(wight.aggroTarget, null);
    ticks(world, 20 * (config.player.respawnDelay + 1));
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
    const before = p.stats.derived;
    const points = unspent(p.data);
    world.grantXp(p, xpToNext(1));
    const ev = world.drainEvents();
    assert.deepEqual(ev, [{ t: "event", kind: "level_up", target: p.id, level: 2 }]);
    assert.equal(p.hp, world.maxHpOf(p));
    assert.ok(p.stats.derived.maxHp > before.maxHp);
    assert.ok(p.stats.derived.hit > before.hit, "HIT et FLEE suivent le niveau");
    assert.equal(world.selfState(p, 0).unspentPoints, points + 3);
  });

  it("l'XP baisse sur un monstre trop faible", () => {
    const { world, p, wight } = setup();
    p.data.autoCombat.config.retaliate = false; // pas de riposte (2.24) : seule la compétence lancée à la main frappe
    // Niveau 5 contre un monstre de niveau 1 : 60 % de son XP.
    world.grantXp(p, xpToNext(1) + xpToNext(2) + xpToNext(3) + xpToNext(4));
    const xp = p.data.xp;
    world.useSkill(p.id, "ash_arrow", wight.id);
    wight.hp = 1;
    ticks(world, 20 * 10); // recharge de la Flèche de frêne (9 s)
    assert.equal(world.useSkill(p.id, "ash_arrow", wight.id), "ok");
    const gained = p.data.xp - xp;
    assert.ok(gained > 0 && gained < MONSTER_TYPES_BY_ID.get("moss_wight")!.xp);
  });

  it("équiper par la simulation : stats, self, inventory, instantané", () => {
    const { world, p } = setup({ monsters: false });
    const item = createItem("linen_tunic");
    p.data.inventory.push(item);
    assert.equal(world.equipItem(p.id, item.uid), "ok");
    assert.ok(p.selfDirty && p.inventoryDirty);
    const me = world.snapshot().find((e) => e.id === p.id)!;
    assert.equal(me.maxHp, world.maxHpOf(p));
    assert.equal(world.selfState(p, 0).derived.def, item.equip!.total.def);
    assert.equal(world.selfState(p, 0).equipment.armor?.uid, item.uid);
    assert.equal(world.equipItem(p.id, item.uid), "invalid_item");
    assert.equal(world.unequipItem(p.id, "armor"), "ok");
    assert.equal(world.unequipItem(p.id, "armor"), "invalid_item");
    assert.equal(world.raiseAttribute(p.id, "str", 60), "not_enough_points");
    assert.equal(world.raiseAttribute(p.id, "str", 99), "attribute_max");
  });

  it("instantané : niveau, type, attribution et rôle", () => {
    const { world, p, wight } = setup();
    world.useSkill(p.id, "ash_arrow", wight.id);
    const snap = world.snapshot();
    const m = snap.find((e) => e.id === wight.id)!;
    assert.equal(m.monsterType, "moss_wight");
    assert.equal(m.level, MONSTER_TYPES_BY_ID.get("moss_wight")!.level);
    assert.equal(m.taggedBy, p.id);
    const me = snap.find((e) => e.id === p.id)!;
    assert.equal(me.job, "archer");
    assert.equal(me.level, 1);
  });
});

describe("contrat 2.1", () => {
  it("set_build (2.20) : refusé en combat, accepté 5 s après la dernière frappe ; chaque build a ses points", () => {
    const { world, p, wight } = setup();
    assert.equal(world.useSkill(p.id, "ash_arrow", wight.id), "ok");
    assert.equal(world.selfState(p, 0).inCombat, true);
    assert.equal(world.setBuild(p.id, 1), "in_combat");
    assert.equal(world.resetAttributePoints(p.id), "in_combat");
    // Le monstre est loin d'être mort : on l'écarte pour qu'il ne riposte plus.
    world.removePlayer(p.id);
    const q = world.addPlayer({ characterId: 1, name: "J1", data: p.data });
    q.lastAttackAt = world.time;
    ticks(world, 5 * 20 - 2);
    assert.equal(world.setBuild(q.id, 1), "in_combat");
    ticks(world, 3);
    assert.equal(world.evolveJob(q.id, "bulwark"), "not_unlocked", "pas sa classe de départ");
    assert.equal(world.evolveJob(q.id, "hunter"), "not_unlocked", "métier insuffisant");
    assert.equal(world.setBuild(q.id, 1), "ok");
    const self = world.selfState(q, 0);
    assert.equal(self.job, "archer", "la classe ne change pas");
    assert.equal(self.build, 1);
    assert.deepEqual(self.skills.base.levels, {}, "nouveau build : arbre vierge");
    assert.equal(self.unspentPoints, attributePointsAt(1), "nouveau build : tous les points d'attributs");
    assert.equal(self.equipment.weapon, undefined);
    assert.equal(self.wornElsewhere.length, 1, "l'arc reste porté par le build 1");
    assert.deepEqual(self.wornElsewhere[0]!.builds, [0]);
    assert.equal(world.setBuild(q.id, 0), "ok");
    assert.deepEqual(world.selfState(q, 0).skills.base.levels, { ash_arrow: 1 }, "compétences du build 1 retrouvées");
    assert.ok(world.selfState(q, 0).unspentPoints < attributePointsAt(1));
    assert.equal(world.resetAttributePoints(q.id), "ok");
    assert.equal(world.selfState(q, 0).unspentPoints, attributePointsAt(1), "attributs remis à zéro, points rendus");
    assert.ok(q.stats.derived.maxHp > 0);
  });

  it("inCombat qui change renvoie self", () => {
    const { world, p, wight } = setup();
    world.selfState(p, 0);
    p.selfDirty = false;
    world.useSkill(p.id, "ash_arrow", wight.id);
    p.selfDirty = false;
    world.selfState(p, 0);
    world.step();
    assert.equal(p.selfDirty, false, "toujours en combat : rien de neuf");
    p.lastAttackAt = -Infinity;
    p.lastDamagedAt = -Infinity;
    world.step();
    assert.equal(p.selfDirty, true, "sortie de combat : self à renvoyer");
  });

  it("self : cible de l'auto-combat, recharge globale, renforts en temps serveur, attributs répartis", () => {
    const { world, p, wight } = setup();
    p.data.autoCombat.config.skillOrder = []; // attaque normale seule
    world.setAutoEnabled(p.id, true);
    world.step();
    const s = world.selfState(p, 1_000_000);
    assert.equal(s.autoCombat.target, wight.id);
    // Attaque normale : recharge = délai d'ASPD, sans délai après lancer.
    assert.equal(s.globalCooldownUntil, 0);
    assert.equal(s.cooldownsUntil.attack, 1_000_000 + s.derived.attackDelayMs);
    let xp = 0;
    for (let l = 1; l < 8; l++) xp += xpToNext(l);
    world.grantXp(p, xp);
    const str = p.data.attributes.str;
    assert.equal(world.raiseAttribute(p.id, "str", 2), "ok");
    world.setAutoEnabled(p.id, false);
    ticks(world, 30);
    p.data.skills.base.owl_eye = 3;
    p.data.skills.base.eagle_eye = 1;
    p.data.skills.base.skadi_focus = 1;
    p.data.autoCombat.config.supportOrder = ["skadi_focus"];
    assert.equal(world.useSkill(p.id, "skadi_focus", null), "ok");
    const s2 = world.selfState(p, 2_000_000);
    assert.equal(s2.attributes.str, str + 2);
    assert.deepEqual(s2.buffs.map((b) => b.stat), ["agi", "dex"]);
    assert.equal(s2.buffs[0]!.until, 2_000_000 + 60_000);
  });

  it("use_skill enemy sans cible : cible de l'auto, sinon le plus proche à portée, sinon invalid_target", () => {
    const { world, p, wight } = setup();
    p.pos = { x: 1.5, y: 4.5 };
    wight.pos = { x: 10.5, y: 1.5 };
    assert.equal(world.useSkill(p.id, "ash_arrow", null), "invalid_target", "aucun monstre à portée");
    wight.pos = { x: 4.5, y: 4.5 };
    assert.equal(world.useSkill(p.id, "ash_arrow", null), "ok");
    assert.equal(wight.taggedBy, p.id);
  });

  it("poursuite façon Ragnarok : hors de portée de poursuite, le monstre lâche sa cible sur place, sans soin ni retour", () => {
    const { world, p, wight } = setup();
    world.useSkill(p.id, "ash_arrow", wight.id);
    assert.equal(wight.aggroTarget, p.id);
    const hp = wight.hp;
    p.pos = { x: wight.pos.x + wight.type.chaseRange + 1, y: wight.pos.y };
    const where = { ...wight.pos };
    world.step();
    assert.equal(wight.aggroTarget, null, "cible perdue");
    assert.equal(wight.hp, hp, "PV gardés");
    assert.ok(Math.hypot(wight.pos.x - where.x, wight.pos.y - where.y) < 0.5, "reste sur place");
    assert.equal(world.snapshot().find((e) => e.id === wight.id)!.evading, undefined, "jamais inattaquable");
    const q = addPlayer(world, 2);
    q.pos = { x: wight.pos.x + 2, y: wight.pos.y };
    assert.equal(world.useSkill(q.id, "ash_arrow", wight.id), "ok", "attaquable aussitôt");
  });

  it("poursuite façon Ragnarok : pas de laisse autour du point d'apparition", () => {
    const { world, p, wight } = setup();
    world.useSkill(p.id, "ash_arrow", wight.id);
    wight.pos = { x: wight.spawn.x + 15, y: wight.spawn.y };
    p.pos = { x: wight.pos.x + 2, y: wight.pos.y };
    world.step();
    assert.equal(wight.aggroTarget, p.id, "loin de son point d'apparition, il poursuit toujours");
  });

  it("zone : types de monstres présents", () => {
    assert.deepEqual(
      zone.info.monsterTypes.map((t) => t.id),
      ["moss_wight", "rime_boar"],
    );
    const boar = MONSTER_TYPES_BY_ID.get("rime_boar")!;
    assert.deepEqual(zone.info.monsterTypes[1], {
      id: "rime_boar",
      name: boar.name,
      minLevel: boar.level,
      maxLevel: boar.level,
      level: boar.level,
      element: "earth",
      elementLevel: 1,
      race: "brute",
      size: "small",
      aggressive: false,
      assist: false,
      immobile: false,
      boss: false,
      mvp: false,
      escort: false,
      hunt: huntInfo("rime_boar"),
    });
  });

  it("inventaire plein : loot.lost annonce le butin perdu", () => {
    const { world, p, wight } = setup({ rng: () => 0 });
    for (let i = 0; i < 100; i++) p.data.inventory.push(createItem("moss_hood"));
    wight.hp = 1;
    assert.equal(world.useSkill(p.id, "ash_arrow", wight.id), "ok");
    const loot = world.drainOutbox().find((o) => o.to === p.id)!.msg;
    assert.ok(loot.lost && loot.lost.length > 0);
  });
});

describe("soin contre les morts-vivants (Heal de Ragnarok)", () => {
  // Joueur en (1.5, 1.5), un haugbúi des cairns (mort-vivant) en (3.5, 1.5), un sanglier de givre en (5.5, 1.5).
  const undeadZone = zoneFromMap("u", "Test", ["#######", "#P.u.b#", "#######"], { u: "cairn_haugbui", b: "rime_boar" });
  function undeadSetup() {
    const world = new World(undeadZone, { rng: () => 0.1 });
    const data = newCharacterData("u", undeadZone.playerSpawn, "support");
    data.skills.base.eir_breath = 1;
    Object.assign(data.autoCombat.config, normalizeBars(["eir_breath"], []));
    data.attributes.int = 30;
    data.hp = Number.MAX_SAFE_INTEGER;
    const p = world.addPlayer({ characterId: 1, name: "J1", data });
    const monsters = world.allMonsters() as Monster[];
    const haugbui = monsters.find((m) => m.type.id === "cairn_haugbui")!;
    const boar = monsters.find((m) => m.type.id === "rime_boar")!;
    return { world, p, haugbui, boar };
  }
  /** Soin du Souffle d'Eir niveau 1 (facteur 12) du joueur. */
  const healOf = (p: { data: { level: number }; stats: { attributes: { int: number } } }) => healAmount(p.data.level, p.stats.attributes.int, 12);

  it("le Souffle d'Eir sur un mort-vivant lui inflige la moitié du soin, multipliée par le sacré contre mort-vivant", () => {
    const { world, p, haugbui } = undeadSetup();
    const before = haugbui.hp;
    assert.equal(world.useSkill(p.id, "eir_breath", haugbui.id), "ok");
    const pct = elementModifier("holy", haugbui.type.element, haugbui.type.elementLevel);
    assert.ok(pct > 100);
    assert.equal(before - haugbui.hp, Math.floor((healOf(p) * pct) / 200));
    assert.ok(world.drainEvents().some((e) => e.kind === "damage" && e.target === haugbui.id && e.skill === "eir_breath"));
  });

  it("sur un monstre vivant, le Souffle d'Eir part sur soi et ne le blesse pas", () => {
    const { world, p, boar } = undeadSetup();
    const before = boar.hp;
    assert.equal(world.useSkill(p.id, "eir_breath", boar.id), "ok");
    assert.equal(boar.hp, before);
    assert.ok(world.drainEvents().some((e) => e.kind === "heal" && e.target === p.id));
  });

  it("en auto, sans personne à soigner, le soin sert d'attaque contre un mort-vivant", () => {
    const { world, p, haugbui } = undeadSetup();
    world.setAutoEnabled(p.id, true);
    world.setAutoConfig(p.id, { ...p.data.autoCombat.config, targets: ["cairn_haugbui"], restBelowPct: null, potionBelowPct: null });
    ticks(world, 60);
    assert.ok(haugbui.hp < haugbui.maxHp);
    assert.ok(world.drainEvents().some((e) => e.kind === "damage" && e.target === haugbui.id && e.skill === "eir_breath"));
  });
});
