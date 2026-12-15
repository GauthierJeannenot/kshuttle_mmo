import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { config } from "../src/config.ts";
import { World } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";

// Salle ouverte : joueur en (1.5, 1.5), un monstre en (2.5, 1.5) à portée.
const zone = zoneFromMap("t", "Test", [
  "##########",
  "#PM......#",
  "#........#",
  "#........#",
  "##########",
]);
const DT = 1 / 20;

function setup() {
  // Aléa fixe : les monstres font une pause d'errance (rng < 0.4).
  const world = new World(zone, { rng: () => 0.1 });
  const player = world.addPlayer({ characterId: 1, name: "Alice" });
  const monster = world.allMonsters()[0]!;
  return { world, player, monster };
}

function runSeconds(world: World, seconds: number) {
  for (let i = 0; i < Math.round(seconds / DT); i++) world.step(DT);
}

describe("simulation", () => {
  it("déplace le joueur à vitesse fixe et acquitte le seq", () => {
    const { world, player } = setup();
    player.pos = { x: 1.5, y: 2.5 };
    world.setMove(player.id, 7, { x: 1, y: 0 });
    runSeconds(world, 1);
    assert.ok(Math.abs(player.pos.x - (1.5 + config.player.speed)) < 1e-6, `x = ${player.pos.x}`);
    assert.equal(player.ackSeq, 7);
    // Un seq périmé est ignoré.
    world.setMove(player.id, 3, { x: -1, y: 0 });
    world.step(DT);
    assert.ok(player.pos.x > 5.4);
  });

  it("le joueur est arrêté par les murs", () => {
    const { world, player } = setup();
    world.setMove(player.id, 1, { x: 0, y: -1 });
    runSeconds(world, 1);
    assert.ok(Math.abs(player.pos.y - (1 + config.player.radius)) < 1e-9);
  });

  it("attaque à portée : dégâts et événement damage", () => {
    const { world, player, monster } = setup();
    assert.equal(world.attack(player.id, monster.id), "ok");
    assert.equal(monster.hp, config.monster.maxHp - config.player.attackDamage);
    const events = world.drainEvents();
    assert.deepEqual(events, [
      { t: "event", kind: "damage", target: monster.id, amount: config.player.attackDamage, source: player.id },
    ]);
  });

  it("refuse hors de portée, pendant la recharge, et sur un joueur (pas de PvP)", () => {
    const { world, player, monster } = setup();
    assert.equal(world.attack(player.id, monster.id), "ok");
    assert.equal(world.attack(player.id, monster.id), "cooldown");
    const other = world.addPlayer({ characterId: 2, name: "Bob" });
    runSeconds(world, config.player.attackCooldown + 0.1);
    assert.equal(world.attack(player.id, other.id), "invalid_target");
    assert.equal(world.attack(player.id, "inexistant"), "no_target");
    player.pos = { x: 8.5, y: 3.5 };
    monster.aggroTarget = null;
    assert.equal(world.attack(player.id, monster.id), "out_of_range");
  });

  it("le monstre riposte contre son agresseur", () => {
    const { world, player, monster } = setup();
    world.attack(player.id, monster.id);
    world.drainEvents();
    runSeconds(world, 0.1);
    assert.equal(monster.aggroTarget, player.id);
    assert.equal(player.hp, config.player.maxHp - config.monster.attackDamage);
    const ev = world.drainEvents();
    assert.ok(ev.some((e) => e.kind === "damage" && e.target === player.id && e.source === monster.id));
  });

  it("le monstre poursuit son agresseur qui s'éloigne", () => {
    const { world, player, monster } = setup();
    world.attack(player.id, monster.id);
    player.pos = { x: 6.5, y: 2.5 };
    const before = monster.pos.x;
    runSeconds(world, 1);
    assert.ok(monster.pos.x > before + 1, "le monstre s'est rapproché");
  });

  it("mort et réapparition du monstre, qui reste visible à 0 PV entre les deux", () => {
    const { world, player, monster } = setup();
    const hits = Math.ceil(config.monster.maxHp / config.player.attackDamage);
    for (let i = 0; i < hits; i++) {
      assert.equal(world.attack(player.id, monster.id), "ok");
      if (i < hits - 1) runSeconds(world, config.player.attackCooldown + DT);
    }
    assert.equal(monster.hp, 0);
    const events = world.drainEvents();
    assert.ok(events.some((e) => e.kind === "death" && e.target === monster.id && e.source === player.id));
    assert.equal(world.attack(player.id, monster.id), "target_dead");
    assert.equal(world.snapshot().find((e) => e.id === monster.id)?.hp, 0);

    runSeconds(world, config.monster.respawnDelay + DT);
    assert.equal(monster.hp, config.monster.maxHp);
    assert.deepEqual(monster.pos, monster.spawn);
    assert.ok(world.drainEvents().some((e) => e.kind === "respawn" && e.target === monster.id));
  });

  it("mort et réapparition du joueur au point d'apparition", () => {
    const { world, player, monster } = setup();
    player.hp = 1;
    world.attack(player.id, monster.id);
    runSeconds(world, 0.1);
    assert.equal(player.hp, 0);
    assert.equal(monster.aggroTarget, null, "le monstre lâche un joueur mort");
    assert.ok(world.drainEvents().some((e) => e.kind === "death" && e.target === player.id));

    // Mort : ne bouge pas, ne peut pas attaquer.
    world.setMove(player.id, 1, { x: 1, y: 0 });
    world.step(DT);
    assert.equal(world.attack(player.id, monster.id), "attacker_dead");

    runSeconds(world, config.player.respawnDelay + DT);
    assert.equal(player.hp, config.player.maxHp);
    assert.deepEqual(player.pos, zone.playerSpawn);
    assert.ok(world.drainEvents().some((e) => e.kind === "respawn" && e.target === player.id));
  });

  it("un personnage sauvegardé mort ou dans un mur revient au point d'apparition", () => {
    const world = new World(zone, { spawnMonsters: false });
    const dead = world.addPlayer({ characterId: 1, name: "A", pos: { x: 5.5, y: 2.5 }, hp: 0 });
    assert.equal(dead.hp, config.player.maxHp);
    assert.deepEqual(dead.pos, zone.playerSpawn);
    const inWall = world.addPlayer({ characterId: 2, name: "B", pos: { x: 0.5, y: 0.5 }, hp: 50 });
    assert.deepEqual(inWall.pos, zone.playerSpawn);
    assert.equal(inWall.hp, 50);
  });

  it("les monstres errent sans traverser les murs ni s'éloigner indéfiniment", () => {
    let seed = 1;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const world = new World(zone, { rng });
    const m = world.allMonsters()[0]!;
    for (let i = 0; i < 20 * 120; i++) {
      world.step(DT);
      assert.ok(world.isValidPosition(m.pos, m.radius));
      // Marge : une phase d'errance entamée juste sous le rayon peut le dépasser un peu.
      const margin = config.monster.speed * config.monster.wanderPhase[1];
      assert.ok(Math.hypot(m.pos.x - m.spawn.x, m.pos.y - m.spawn.y) <= config.monster.wanderRadius + margin);
    }
  });
});
