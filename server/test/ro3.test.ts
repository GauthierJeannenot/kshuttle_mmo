/**
 * Propositions tirées de Ragnarok 3 (contrat 2.24) : heure de bonus, build conseillé, riposte, Plume de Huginn
 * (Fly Wing), failles et récompenses de boss en plus du MVP.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BONUS_HOUR, BOSS_BONUS, FLY_WING_ITEM, RIFT, type ServerMessage } from "../../shared/protocol.ts";
import { createItem, skillLevel, unspent } from "../src/character.ts";
import { dailyDay, nextDailyReset } from "../src/daily.ts";
import { REFERENCE_BUILDS_BY_ID } from "../src/content/reference-builds.ts";
import { MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { ITEMS_BY_ID } from "../src/content/items.ts";
import { SHOP_BY_ITEM } from "../src/content/shop.ts";
import { parseClientMessage } from "../src/validate.ts";
import { World, type Monster, type Player } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";
import { jobData } from "./helpers.ts";

const MAP = [
  "##############################",
  "#P...........................#",
  "#............................#",
  "#............................#",
  "#............................#",
  "#............................#",
  "#............................#",
  "#..........................w.#",
  "##############################",
];

const ticks = (world: World, n: number) => {
  for (let i = 0; i < n; i++) world.step();
};

const hit = (world: World, m: Monster, p: Player, amount: number) =>
  (world as unknown as { damageMonster(m: Monster, p: Player, amount: number, skill: string): number }).damageMonster(m, p, amount, "test");

/** Monde d'essai à horloge réglable ; `boss` ajoute Eldkló. */
function setup(opts: { boss?: boolean; rng?: () => number; monsters?: boolean } = {}) {
  let clock = Date.UTC(2026, 11, 19, 12, 0, 0);
  const zone = zoneFromMap("t", "Test", MAP, { w: "moss_wight" }, {}, {}, opts.boss ? "eldklo" : null);
  const world = new World(zone, { rng: opts.rng ?? (() => 0.5), now: () => clock, spawnMonsters: opts.monsters ?? true });
  const add = (id: number, job: "guardian" | "archer" | "support" = "archer") =>
    world.addPlayer({ characterId: id, name: `J${id}`, data: jobData("t", zone.playerSpawn, job) });
  const advance = (ms: number) => {
    clock += ms;
  };
  return { world, zone, add, advance, now: () => clock };
}

const outboxOf = (world: World, p: Player): ServerMessage[] => world.drainOutbox().filter((o) => o.to === p.id).map((o) => o.msg);

describe("heure de bonus", () => {
  it("le jour change à 3 h, heure de Paris", () => {
    // 19/12 à 1 h 30 UTC = 2 h 30 à Paris : encore le jour du 18.
    assert.equal(dailyDay(Date.UTC(2026, 11, 19, 1, 30)), "2026-12-18");
    assert.equal(dailyDay(Date.UTC(2026, 11, 19, 2, 30)), "2026-12-19");
    assert.equal(nextDailyReset(Date.UTC(2026, 11, 19, 1, 30)), Date.UTC(2026, 11, 19, 2, 0));
    // Heure d'été : 3 h à Paris = 1 h UTC.
    assert.equal(nextDailyReset(Date.UTC(2026, 6, 1, 12, 0)), Date.UTC(2026, 6, 2, 1, 0));
  });

  it("se met en marche et en pause, se consomme seulement allumée, puis s'éteint seule", () => {
    const { world, add } = setup({ monsters: false });
    const p = add(1);
    assert.equal(world.selfState(p, 0).bonus.remainingMs, BONUS_HOUR.durationMs);
    ticks(world, 20);
    assert.equal(p.data.daily.bonusMs, BONUS_HOUR.durationMs, "éteinte : rien ne se consomme");
    assert.equal(world.setBonus(p.id, true), "ok");
    ticks(world, 20 * 10);
    assert.ok(Math.abs(p.data.daily.bonusMs - (BONUS_HOUR.durationMs - 10_000)) < 1);
    assert.equal(world.setBonus(p.id, false), "ok");
    ticks(world, 20 * 10);
    assert.ok(Math.abs(p.data.daily.bonusMs - (BONUS_HOUR.durationMs - 10_000)) < 1, "en pause");
    // Hors ligne (échoppe tenue sans joueur) : pas de décompte.
    world.setBonus(p.id, true);
    world.setOffline(p.id, true);
    ticks(world, 20);
    assert.ok(Math.abs(p.data.daily.bonusMs - (BONUS_HOUR.durationMs - 10_000)) < 1);
    world.setOffline(p.id, false);
    p.data.daily.bonusMs = 40;
    ticks(world, 2);
    assert.equal(p.data.daily.bonusMs, 0);
    assert.equal(p.data.daily.bonusActive, false);
    assert.equal(world.setBonus(p.id, true), "conditions");
  });

  it("revient à 60 min au changement de jour", () => {
    const { world, add, advance } = setup({ monsters: false });
    const p = add(1);
    p.data.daily.bonusMs = 0;
    advance(24 * 3_600_000);
    assert.equal(world.setBonus(p.id, true), "ok");
    assert.equal(p.data.daily.bonusMs, BONUS_HOUR.durationMs);
  });

  it("double l'XP de base et de métier des monstres", () => {
    const gain = (bonus: boolean) => {
      const { world, add } = setup();
      const p = add(1);
      p.data.jobs[p.data.job] = { level: 30, xp: 0 }; // pas de niveau de métier gagné pendant la mesure
      if (bonus) world.setBonus(p.id, true);
      const wight = world.allMonsters().find((m) => m.type.id === "moss_wight")!;
      const xp = p.data.xp;
      const jobXp = p.data.jobs[p.data.job]!.xp;
      hit(world, wight, p, wight.hp);
      return { xp: p.data.xp - xp, jobXp: p.data.jobs[p.data.job]!.xp - jobXp };
    };
    const normal = gain(false);
    const doubled = gain(true);
    assert.ok(normal.xp > 0);
    assert.equal(doubled.xp, normal.xp * 2);
    assert.ok(normal.jobXp > 0);
    assert.ok(Math.abs(doubled.jobXp - normal.jobXp * 2) <= 1);
  });

  it("double la chance des composants et des âmes, pas celle de l'équipement", () => {
    const { world } = setup({ monsters: false });
    // Tirage à 0,6 : un composant à 40 % ne tombe pas sans bonus, tombe avec (80 %).
    const w2 = new World(world.zone, { rng: () => 0.6, spawnMonsters: false });
    const without = w2.rollLoot("moss_wight", false, 1);
    const withBonus = w2.rollLoot("moss_wight", false, 2);
    const kinds = (items: typeof without) => items.map((i) => ITEMS_BY_ID.get(i.def)?.kind);
    assert.ok(withBonus.length >= without.length);
    assert.ok(kinds(withBonus).every((k) => k === "material" || k === "soul"), "le bonus n'ajoute ni équipement");
  });
});

describe("build conseillé", () => {
  it("dépense les points libres et remplit les barres, sans rien remettre à zéro", () => {
    const { world, zone } = setup({ monsters: false });
    const data = jobData("t", zone.playerSpawn, "archer");
    data.level = 15;
    data.jobs.archer = { level: 40, xp: 0 };
    const p = world.addPlayer({ characterId: 1, name: "J1", data });
    const before = unspent(p.data);
    assert.ok(before > 0);
    assert.equal(world.applyReferenceBuild(p.id, "hunter"), "ok");
    assert.ok(unspent(p.data) < before, "points d'attributs dépensés");
    assert.ok(p.data.attributes.dex > p.data.attributes.str, "selon les poids (DEX d'abord)");
    assert.ok(skillLevel(p.data, "owl_eye") > 0, "plan de l'arbre de départ suivi");
    const ref = REFERENCE_BUILDS_BY_ID.get("hunter")!;
    assert.ok(p.data.autoCombat.config.skillOrder.length > 0);
    assert.ok(p.data.autoCombat.config.skillOrder.every((id) => ref.skillOrder.includes(id)));
    assert.equal(world.applyReferenceBuild(p.id, "bulwark"), "invalid_item", "build d'une autre classe");
    assert.equal(world.applyReferenceBuild(p.id, "nope"), "invalid_item");
  });

  it("validation du message", () => {
    assert.ok(parseClientMessage(JSON.stringify({ t: "apply_reference_build", id: "hunter" })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "apply_reference_build" })).ok);
    assert.ok(parseClientMessage(JSON.stringify({ t: "bonus_toggle", enabled: true })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "bonus_toggle", enabled: 1 })).ok);
  });
});

describe("riposte et Plume de Huginn", () => {
  it("en jeu manuel, le joueur frappe le monstre qui l'attaque", () => {
    const { world, add } = setup();
    const p = add(1, "guardian");
    const wight = world.allMonsters().find((m) => m.type.id === "moss_wight")!;
    wight.pos = { x: p.pos.x + 3, y: p.pos.y };
    wight.aggroTarget = p.id;
    const hp = wight.hp;
    ticks(world, 20 * 6);
    assert.ok(wight.hp < hp || wight.respawnAt !== null, "riposte");
  });

  it("sans riposte, il reste les bras croisés", () => {
    const { world, add } = setup();
    const p = add(1, "guardian");
    p.data.autoCombat.config.retaliate = false;
    const wight = world.allMonsters().find((m) => m.type.id === "moss_wight")!;
    wight.pos = { x: p.pos.x + 3, y: p.pos.y };
    wight.aggroTarget = p.id;
    wight.nextAttackAt = Infinity;
    const hp = wight.hp;
    ticks(world, 20 * 6);
    assert.equal(wight.hp, hp);
  });

  it("en auto sur place, il rejoint l'agresseur puis revient à son point d'ancrage", () => {
    const { world, add } = setup();
    const p = add(1, "guardian");
    p.data.autoCombat.config.hunt = { mode: "in_place" };
    world.setAutoEnabled(p.id, true);
    const anchor = { ...p.pos };
    const wight = world.allMonsters().find((m) => m.type.id === "moss_wight")!;
    wight.pos = { x: p.pos.x + 5, y: p.pos.y };
    wight.aggroTarget = p.id;
    wight.nextAttackAt = Infinity;
    const xp = p.data.xp;
    ticks(world, 20 * 10);
    assert.ok(p.data.xp > xp, "l'agresseur est vaincu");
    assert.ok(Math.hypot(p.pos.x - anchor.x, p.pos.y - anchor.y) <= 0.6, "retour au point d'ancrage");
  });

  it("Plume de Huginn : en boutique, téléporte dans la zone, refusée en ville", () => {
    assert.equal(SHOP_BY_ITEM.get(FLY_WING_ITEM)?.price, 60);
    const { world, add } = setup();
    const p = add(1);
    const wing = createItem(FLY_WING_ITEM, { quantity: 2 });
    p.data.inventory.push(wing);
    const before = { ...p.pos };
    assert.equal(world.useItem(p.id, wing.uid), "ok");
    assert.notDeepEqual(p.pos, before);
    assert.ok(world.isValidPosition(p.pos));
    assert.equal(p.data.inventory.find((i) => i.def === FLY_WING_ITEM)?.quantity, 1);

    const town = new World(zoneFromMap("town", "Ville", MAP.map((r) => r.replace("w", ".")), {}, {}, {}, null));
    const q = town.addPlayer({ characterId: 2, name: "J2", data: jobData("town", { x: 2.5, y: 2.5 }, "archer") });
    const w2 = createItem(FLY_WING_ITEM);
    q.data.inventory.push(w2);
    assert.equal(town.useItem(q.id, w2.uid), "conditions");
  });

  it("Plume de Huginn automatique : après N s sans monstre proche, en chasse sur toute la zone", () => {
    const { world, add } = setup();
    const p = add(1);
    p.data.inventory.push(createItem(FLY_WING_ITEM, { quantity: 3 }));
    p.data.autoCombat.config.flyWingAfterSec = 5;
    p.data.autoCombat.config.targets = ["nothing_here"];
    world.setAutoEnabled(p.id, true);
    ticks(world, 20 * 4);
    assert.equal(p.data.inventory.find((i) => i.def === FLY_WING_ITEM)?.quantity, 3);
    ticks(world, 20 * 2);
    assert.equal(p.data.inventory.find((i) => i.def === FLY_WING_ITEM)?.quantity, 2);
    // En rayon : jamais.
    p.data.autoCombat.config.hunt = { mode: "radius", tiles: 5 };
    ticks(world, 20 * 10);
    assert.equal(p.data.inventory.find((i) => i.def === FLY_WING_ITEM)?.quantity, 2);
  });
});

describe("failles", () => {
  it("vagues, fermeture à temps et récompense des participants", () => {
    const { world, add } = setup();
    const p = add(1);
    const other = add(2);
    assert.ok(world.openRift());
    assert.ok(!world.openRift(), "une seule à la fois");
    const open = world.drainAnnouncements();
    assert.equal(open[0]?.t, "rift");
    for (let wave = 1; wave <= RIFT.waves; wave++) {
      const riftMonsters = world.allMonsters().filter((m) => m.rift);
      assert.equal(riftMonsters.length, RIFT.perWave);
      assert.equal(world.riftState()?.wave, wave);
      const snap = world.snapshot(0).find((e) => e.id === riftMonsters[0]!.id);
      assert.equal(snap?.rift, true);
      for (const m of riftMonsters) hit(world, m, p, m.hp);
      ticks(world, 1);
    }
    assert.equal(world.riftState(), null);
    const statuses = world.drainAnnouncements().map((a) => (a.t === "rift" ? a.status : a.t));
    assert.deepEqual(statuses, ["wave", "wave", "closed"]);
    const rewards = world.drainOutbox().filter((o) => o.msg.t === "rift_reward");
    assert.deepEqual(rewards.map((r) => r.to), [p.id], "seuls les participants");
    const msg = rewards[0]!.msg as Extract<ServerMessage, { t: "rift_reward" }>;
    assert.ok(msg.xp > 0);
    assert.equal(msg.items.reduce((n, i) => n + i.quantity, 0), RIFT.rewardComponents);
    assert.ok(msg.items.every((i) => ITEMS_BY_ID.get(i.def)?.kind === "material"));
    assert.ok(!world.allMonsters().some((m) => m.rift), "aucun monstre de faille ne réapparaît");
    void other;
  });

  it("temps écoulé : les monstres restants disparaissent, rien n'est donné", () => {
    const { world, add, advance } = setup();
    const p = add(1);
    world.openRift();
    const m = world.allMonsters().find((x) => x.rift)!;
    hit(world, m, p, 1);
    world.drainAnnouncements();
    advance(RIFT.durationMs);
    ticks(world, 1);
    assert.equal(world.riftState(), null);
    assert.ok(!world.allMonsters().some((x) => x.rift));
    const a = world.drainAnnouncements();
    assert.equal(a[0]?.t === "rift" && a[0].status, "expired");
    assert.ok(!world.drainOutbox().some((o) => o.msg.t === "rift_reward"));
  });

  it("l'auto-combat rejoint la faille (case cochée), sinon garde sa zone de chasse", () => {
    const { world, add } = setup({ monsters: false });
    const p = add(1);
    p.data.autoCombat.config.hunt = { mode: "radius", tiles: 2 };
    world.setAutoEnabled(p.id, true);
    world.openRift();
    const rift = world.allMonsters().filter((m) => m.rift);
    assert.ok(rift.some((m) => m.id === world.chooseTarget(p)?.id));
    p.data.autoCombat.config.joinRifts = false;
    p.autoTarget = null;
    const far = rift.every((m) => Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y) > 2);
    if (far) assert.equal(world.chooseTarget(p), null);
  });

  it("pas de faille en ville", () => {
    const town = new World(zoneFromMap("town", "Ville", MAP.map((r) => r.replace("w", ".")), {}, {}, {}, null));
    assert.ok(!town.canOpenRift());
    assert.ok(!town.openRift());
  });
});

describe("récompenses de boss en plus du MVP", () => {
  it("participation, premier coup (une fois par jour) et dernier coup", () => {
    const { world, add, advance } = setup({ boss: true, rng: () => 0.99 });
    const boss = world.allMonsters().find((m) => m.type.mvp)!;
    const a = add(1);
    const b = add(2);
    const c = add(3);
    hit(world, boss, a, 1); // premier coup, sous le seuil de participation
    hit(world, boss, b, Math.ceil((boss.maxHp * BOSS_BONUS.participationPct) / 100));
    hit(world, boss, c, boss.hp); // dernier coup
    const out = world.drainOutbox().filter((o) => o.msg.t === "boss_bonus").map((o) => ({ to: o.to, msg: o.msg as Extract<ServerMessage, { t: "boss_bonus" }> }));
    const kinds = (p: Player) => out.filter((o) => o.to === p.id).map((o) => o.msg.kind).sort();
    assert.deepEqual(kinds(a), ["first_hit"]);
    assert.deepEqual(kinds(b), ["participation"]);
    assert.deepEqual(kinds(c), ["last_hit", "participation"]);
    const part = out.find((o) => o.to === b.id)!.msg;
    assert.equal(part.items.reduce((n, i) => n + i.quantity, 0), BOSS_BONUS.participationComponents);
    const mvpXp = MONSTER_TYPES_BY_ID.get("eldklo")!.mvpXp;
    assert.ok(out.find((o) => o.to === a.id)!.msg.xp > 0 && out.find((o) => o.to === a.id)!.msg.xp <= mvpXp);
    assert.deepEqual(a.data.daily.firstHits, ["eldklo"]);

    // Le même jour, plus de récompense de premier coup ; le lendemain (après 3 h), de nouveau.
    const again = () => {
      boss.respawnAt = 0;
      ticks(world, 1);
      hit(world, boss, a, 1);
      hit(world, boss, c, boss.hp);
      return world.drainOutbox().some((o) => o.to === a.id && o.msg.t === "boss_bonus" && o.msg.kind === "first_hit");
    };
    assert.equal(again(), false);
    advance(24 * 3_600_000);
    assert.equal(again(), true);
  });
});
