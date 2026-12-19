/**
 * Monstres de Ragnarok (contrat 2.8) : fiches, éléments, comportements et compétences de monstre.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ELEMENT_TABLE, ELEMENTS, MONSTER_SKILL_NAMES } from "../../shared/protocol.ts";
import { PLAYER_SPEED } from "../../shared/simulation.ts";
import { newCharacterData } from "../src/character.ts";
import { jobData } from "./helpers.ts";
import { elementModifier } from "../src/combat/element.ts";
import { MELEE_RANGE, MONSTER_TYPES, MONSTER_TYPES_BY_ID, type MonsterSkill } from "../src/content/monsters.ts";
import { World, type Monster } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";

const ROW = "#" + ".".repeat(28) + "#";
const WALL = "#".repeat(30);

/** Une rangée ouverte de 28 tuiles : le joueur en `P`, les monstres aux lettres données. */
function arena(line: string, spawns: Record<string, string>, rng = () => 0.99) {
  const map = [WALL, "#" + line.padEnd(28, ".") + "#", ROW, WALL];
  const zone = zoneFromMap("t", "Test", map, spawns);
  const world = new World(zone, { rng });
  const p = world.addPlayer({ characterId: 1, name: "J1", data: jobData("t", zone.playerSpawn, "bulwark", { shield_bash: 1, oak_wall: 1 }) });
  return { world, p, monsters: world.allMonsters() as Monster[] };
}

function ticks(world: World, n: number) {
  for (let i = 0; i < n; i++) world.step();
}

describe("fiches de monstre", () => {
  it("chaque type a une fiche complète et des compétences nommées", () => {
    for (const t of MONSTER_TYPES) {
      assert.ok(t.level >= 1 && t.maxHp > 0 && t.atkMax >= t.atkMin, t.id);
      // Les serviteurs de boss (contrat 2.13) ne rapportent pas d'XP.
      assert.ok((t.escort || (t.xp > 0 && t.jobXp > 0)) && t.attackDelayMs > 0 && t.walkSpeedMs > 0, t.id);
      for (const s of t.skills) assert.ok(MONSTER_SKILL_NAMES[s.id], `${t.id} : ${s.id} sans nom`);
    }
  });

  it("échelle : vitesses dans le rapport de Ragnarok, mêlée au contact, distance convertie", () => {
    const hrimkind = MONSTER_TYPES_BY_ID.get("hrimkind")!;
    // 150 ms par case, comme un joueur de Ragnarok : aussi rapide que nos joueurs.
    assert.equal(hrimkind.speed, PLAYER_SPEED);
    assert.equal(MONSTER_TYPES_BY_ID.get("moss_wight")!.attackRange, MELEE_RANGE);
    const myrljos = MONSTER_TYPES_BY_ID.get("myrljos")!;
    assert.equal(myrljos.speed, 0);
    assert.equal(myrljos.attackRange, 4.2);
    assert.equal(myrljos.attackCooldown, 0.8);
  });
});

describe("éléments", () => {
  it("table de Ragnarok : quelques valeurs repères", () => {
    assert.equal(ELEMENT_TABLE.length, 4);
    for (const lv of ELEMENT_TABLE) for (const a of ELEMENTS) assert.equal(Object.keys(lv[a]).length, ELEMENTS.length);
    assert.equal(elementModifier("water", "fire", 1), 150);
    assert.equal(elementModifier("neutral", "ghost", 1), 25);
    assert.equal(elementModifier("fire", "fire", 1), 25);
    assert.equal(elementModifier("holy", "undead", 1), 150);
    assert.equal(elementModifier("neutral", "neutral", 1), 100);
  });
});

describe("comportements", () => {
  it("agressif : attaque un joueur à portée de vue, pas au-delà", () => {
    // Dvergr déchu (agressif) à 3 tuiles, un autre à 20 tuiles.
    const { world, p, monsters } = arena("P..d................d", { d: "fallen_dvergr" });
    ticks(world, 2);
    const [near, far] = monsters.sort((a, b) => a.pos.x - b.pos.x);
    assert.equal(near!.aggroTarget, p.id);
    assert.equal(far!.aggroTarget, null);
  });

  it("passif : ne bouge pas vers un joueur qui ne l'a pas frappé", () => {
    const { world, monsters } = arena("P..w", { w: "moss_wight" });
    ticks(world, 40);
    assert.equal(monsters[0]!.aggroTarget, null);
  });

  it("immobile : frappe de loin sans jamais se déplacer", () => {
    // Mýrljós (agressif, immobile, portée 4,2) à 4 tuiles du joueur.
    const { world, p, monsters } = arena("P...m", { m: "myrljos" });
    const m = monsters[0]!;
    const start = { ...m.pos };
    world.drainEvents();
    ticks(world, 40);
    assert.deepEqual(m.pos, start);
    assert.equal(m.aggroTarget, p.id);
    // Frappe (touchée ou ratée selon HIT et FLEE) sur le joueur.
    assert.ok(world.drainEvents().some((e) => (e.kind === "damage" || e.kind === "miss") && e.source === m.id && e.target === p.id));
  });

  it("entraide : un congénère proche vient aider ; un monstre d'un autre type non", () => {
    const { world, p, monsters } = arena("Pwwb", { w: "iron_wolf", b: "rime_boar" });
    const [w1, w2] = monsters.filter((m) => m.type.id === "iron_wolf");
    const boar = monsters.find((m) => m.type.id === "rime_boar")!;
    assert.equal(world.useSkill(p.id, "shield_bash", w1!.id), "ok");
    assert.equal(w2!.aggroTarget, p.id);
    assert.equal(boar.aggroTarget, null);
  });

  it("sensible aux sorts : un Troll au repos se jette sur qui lance une compétence près de lui", () => {
    const { world, p, monsters } = arena("Pw..t", { w: "moss_wight", t: "cave_troll" });
    const wight = monsters.find((m) => m.type.id === "moss_wight")!;
    const troll = monsters.find((m) => m.type.id === "cave_troll")!;
    // L'attaque normale ne l'alerte pas, une compétence si.
    assert.equal(world.useSkill(p.id, "attack", wight.id), "ok");
    assert.equal(troll.aggroTarget, null);
    assert.equal(world.useSkill(p.id, "shield_bash", wight.id), "ok");
    assert.equal(troll.aggroTarget, p.id);
  });

  it("change de cible : un agressif suit son dernier agresseur, un passif garde le premier", () => {
    const { world, p, monsters } = arena("Pdb", { d: "fallen_dvergr", b: "rime_boar" });
    const p2 = world.addPlayer({ characterId: 2, name: "J2", data: jobData("t", p.pos, "bulwark", { shield_bash: 1, oak_wall: 1 }) });
    // Pas de riposte (2.24) : seules les frappes à la main comptent.
    p.data.autoCombat.config.retaliate = false;
    p2.data.autoCombat.config.retaliate = false;
    const dvergr = monsters.find((m) => m.type.id === "fallen_dvergr")!;
    const boar = monsters.find((m) => m.type.id === "rime_boar")!;
    for (const m of [dvergr, boar]) {
      m.hp = m.maxHp = 100_000;
      // Ils ne frappent pas : on ne regarde que leur choix de cible.
      m.nextAttackAt = Infinity;
      m.pos = { x: p.pos.x + 1, y: p.pos.y };
      assert.equal(world.useSkill(p.id, "shield_bash", m.id), "ok");
      ticks(world, 400); // recharge du Rempart (tempo de classe)
    }
    for (const m of [dvergr, boar]) {
      m.pos = { x: p2.pos.x + 1, y: p2.pos.y };
      assert.equal(world.useSkill(p2.id, "shield_bash", m.id), "ok");
      ticks(world, 400); // recharge du Rempart (tempo de classe)
    }
    assert.equal(dvergr.aggroTarget, p2.id);
    assert.equal(boar.aggroTarget, p.id);
  });
});

describe("compétences de monstre", () => {
  it("camouflage : invisible à l'instantané, inattaquable, révélé par sa propre attaque", () => {
    // Aucun des 9 monstres ne se camoufle : on prête la compétence à un Dvergr le temps du test.
    const type = MONSTER_TYPES_BY_ID.get("fallen_dvergr")! as { skills: MonsterSkill[] };
    const saved = type.skills;
    type.skills = [{ id: "mob_cloak", effect: { kind: "cloak" }, states: ["attack", "chase", "idle"], ratePermil: 1000, delayMs: 5000, castMs: 200 }];
    try {
      const { world, p, monsters } = arena("P....w", { w: "fallen_dvergr" }, () => 0);
      const m = monsters[0]!;
      ticks(world, 10);
      assert.equal(m.hidden, true);
      assert.equal(world.snapshot().find((e) => e.id === m.id)!.hidden, true);
      assert.equal(world.useSkill(p.id, "shield_bash", m.id), "invalid_target");
      // Agressif, il finit par frapper : la frappe le révèle.
      let revealed = false;
      for (let i = 0; i < 400 && !revealed; i++) {
        world.step();
        revealed = world.drainEvents().some((e) => (e.kind === "damage" || e.kind === "miss") && e.source === m.id);
      }
      assert.ok(revealed);
      assert.equal(m.hidden, false);
    } finally {
      type.skills = saved;
    }
  });

  it("accélération : le Troll court plus vite pendant 60 s", () => {
    const { world, p, monsters } = arena("P.....t", { t: "cave_troll" }, () => 0);
    const m = monsters[0]!;
    m.aggroTarget = p.id;
    m.nextAttackAt = Infinity;
    ticks(world, 40);
    assert.ok(m.hasteUntil > world.time);
  });

  it("frappe élémentaire : annoncée par l'événement skill, puis des dégâts", () => {
    const { world, p, monsters } = arena("Pw", { w: "iron_wolf" }, () => 0);
    const m = monsters[0]!;
    m.aggroTarget = p.id;
    world.drainEvents();
    ticks(world, 5);
    const events = world.drainEvents();
    assert.ok(events.some((e) => e.kind === "skill" && e.source === m.id && e.skill === "mob_fire_attack"));
    assert.ok(events.some((e) => e.kind === "damage" && e.source === m.id && e.target === p.id));
  });
});
