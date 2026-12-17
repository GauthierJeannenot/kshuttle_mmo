/**
 * Contrat 2.12 : effets d'état de Ragnarok pre-renewal (chance, durée, immunités, effets, soins, auto-combat).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CURABLE_AILMENTS, type StatusAilment } from "../../shared/protocol.ts";
import { createItem, newCharacterData } from "../src/character.ts";
import { ailmentChancePct, ailmentDurationMs, type AilmentTarget } from "../src/combat/ailments.ts";
import { zeroAttributes } from "../src/combat/stats.ts";
import { ITEMS_BY_ID } from "../src/content/items.ts";
import { SHOP } from "../src/content/shop.ts";
import { World, type Monster, type Player } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";

const MAP = ["##########", "#P.w.....#", "#........#", "#........#", "##########"];
const zone = zoneFromMap("t", "Test", MAP, { w: "moss_wight" });

function target(over: Partial<AilmentTarget> & { attrs?: Partial<ReturnType<typeof zeroAttributes>> } = {}): AilmentTarget {
  const attributes = { ...zeroAttributes(), luk: 1, ...over.attrs };
  return { player: true, level: 1, attributes, mdef: 0, boss: false, race: null, element: null, ...over };
}

function setup(options: { monsters?: boolean; rng?: () => number } = {}) {
  const world = new World(zone, { rng: options.rng ?? (() => 0.1), spawnMonsters: options.monsters ?? false });
  const data = newCharacterData("t", zone.playerSpawn, "hunter");
  data.level = 10;
  const p = world.addPlayer({ characterId: 1, name: "J1", data });
  return { world, p };
}

/** Accès aux méthodes privées du moteur d'états. */
type Engine = {
  applyAilment(t: Player | Monster, a: StatusAilment, chance: number, ms: number | null, src: Player | Monster | null): boolean;
  hasAilment(e: Player | Monster, a: StatusAilment): boolean;
};
const engine = (w: World) => w as unknown as Engine;

function give(p: Player, def: string, quantity = 1) {
  const item = createItem(def, { quantity });
  p.data.inventory.push(item);
  return item;
}

function ticks(world: World, n: number) {
  for (let i = 0; i < n; i++) world.step();
}

describe("formules de résistance (Ragnarok pre-renewal)", () => {
  it("VIT réduit poison et étourdissement ; 100 VIT = insensible", () => {
    assert.equal(ailmentChancePct("stun", 50, target(), { level: 1, luk: 0 }), 50 - 0.1);
    assert.equal(ailmentChancePct("stun", 50, target({ attrs: { vit: 50 } }), { level: 1, luk: 0 }), 25 - 0.1);
    assert.equal(ailmentChancePct("poison", 100, target({ attrs: { vit: 100 } }), { level: 1, luk: 0 }), 0);
  });

  it("chaque état a sa résistance : INT contre le sommeil, MDEF contre le gel, CHA contre la malédiction", () => {
    const src = { level: 1, luk: 0 };
    assert.equal(ailmentChancePct("sleep", 100, target({ attrs: { int: 100 } }), src), 0);
    assert.equal(ailmentChancePct("freeze", 100, target({ mdef: 100 }), src), 0);
    assert.ok(ailmentChancePct("curse", 100, target({ attrs: { luk: 99 } }), src) < 1);
    // Le niveau du responsable aide.
    assert.ok(ailmentChancePct("stun", 50, target({ level: 1 }), { level: 90, luk: 0 }) > 50 - 0.1);
  });

  it("insensibles : boss à tout, morts-vivants au gel et à la pétrification, CHA 0 à la malédiction", () => {
    const src = { level: 1, luk: 0 };
    assert.equal(ailmentChancePct("poison", 100, target({ boss: true }), src), 0);
    assert.equal(ailmentChancePct("freeze", 100, target({ race: "undead" }), src), 0);
    assert.equal(ailmentChancePct("stone", 100, target({ element: "undead" }), src), 0);
    assert.ok(ailmentChancePct("poison", 100, target({ race: "undead" }), src) > 0);
    assert.equal(ailmentChancePct("curse", 100, target({ attrs: { luk: 0 } }), src), 0);
  });

  it("les âmes (resist) réduisent la chance", () => {
    assert.equal(ailmentChancePct("stun", 100, target({ attrs: { luk: 0 }, level: 1, resistPct: 100 }), { level: 1, luk: 0 }), 0);
  });

  it("durées : réduites par la stat de résistance, la pétrification jamais, au moins 1 s", () => {
    const src = { level: 1, luk: 0 };
    assert.equal(ailmentDurationMs("stun", 5000, target({ attrs: { vit: 50, luk: 0 } }), src), 2500);
    assert.equal(ailmentDurationMs("stone", 20_000, target({ attrs: { vit: 99 } }), src), 20_000);
    assert.equal(ailmentDurationMs("poison", 60_000, target({ player: false, attrs: { vit: 0 } }), src), 30_000);
    assert.equal(ailmentDurationMs("sleep", 30_000, target({ attrs: { int: 100 } }), src), 1000);
  });
});

describe("effets d'état dans la simulation", () => {
  it("un état posé est signalé, visible dans l'instantané, et expire", () => {
    const { world, p } = setup();
    assert.ok(engine(world).applyAilment(p, "silence", 100, 2000, null));
    const ev = world.drainEvents().find((e) => e.kind === "ailment");
    assert.deepEqual(ev, { t: "event", kind: "ailment", target: p.id, ailment: "silence", on: true });
    const snap = world.snapshot(1_000_000).find((e) => e.id === p.id)!;
    assert.equal(snap.ailments?.[0]?.ailment, "silence");
    // Déjà actif : ne se recharge pas.
    assert.equal(engine(world).applyAilment(p, "silence", 100, 60_000, null), false);
    ticks(world, 2 * 20 + 2);
    assert.equal(engine(world).hasAilment(p, "silence"), false);
    assert.ok(world.drainEvents().some((e) => e.kind === "ailment" && !e.on));
  });

  it("étourdi : ni compétence ni potion ; réduit au silence : pas de compétence", () => {
    const { world, p } = setup({ monsters: true });
    const potion = give(p, "mead_sip");
    engine(world).applyAilment(p, "stun", 100, 5000, null);
    assert.equal(world.useItem(p.id, potion.uid), "incapacitated");
    const m = world.allMonsters()[0] as Monster;
    assert.equal(world.useSkill(p.id, "attack", m.id), "incapacitated");
  });

  it("poison : perte de PV chaque seconde jusqu'à 25 %, sans régénération ; DEF douce −25 %", () => {
    const { world, p } = setup();
    const maxHp = world.maxHpOf(p);
    const soft = p.stats.derived.defSoft;
    engine(world).applyAilment(p, "poison", 100, 600_000, null);
    assert.equal(p.stats.derived.defSoft, Math.floor((soft * 75) / 100));
    ticks(world, 20 * 120);
    assert.equal(Math.ceil(p.hp), Math.floor(maxHp / 4));
  });

  it("saignement : ne tue jamais, s'arrête à 1 PV (choix de Gauthier)", () => {
    const { world, p } = setup({ rng: () => 0.5 });
    assert.ok(engine(world).applyAilment(p, "bleeding", 100, 120_000, null));
    ticks(world, 20 * 30);
    assert.equal(Math.ceil(p.hp), 1);
    assert.equal(p.respawnAt, null);
  });

  it("gel : élément Eau, cesse au premier coup", () => {
    const { world, p } = setup({ monsters: true, rng: () => 0 });
    const m = world.allMonsters()[0] as Monster;
    assert.ok(engine(world).applyAilment(m, "freeze", 100, 10_000, p));
    assert.equal(engine(world).hasAilment(m, "freeze"), true);
    m.pos = { x: p.pos.x + 1, y: p.pos.y };
    world.useSkill(p.id, "attack", m.id);
    assert.equal(engine(world).hasAilment(m, "freeze"), false);
  });

  it("potions d'état : soignent sans rendre de PV ; la boutique les vend", () => {
    const { world, p } = setup();
    for (const id of ["angelica_sprig", "sage_infusion", "urd_water", "eir_elixir"]) {
      assert.ok(SHOP.some((s) => s.item === id), id);
      assert.equal(ITEMS_BY_ID.get(id)?.kind, "consumable");
    }
    engine(world).applyAilment(p, "curse", 100, 30_000, null);
    assert.equal(p.stats.attributes.luk, 0, "maudit : CHA à 0");
    const water = give(p, "urd_water");
    assert.equal(world.useItem(p.id, water.uid), "ok");
    assert.equal(engine(world).hasAilment(p, "curse"), false);
    assert.ok(p.stats.attributes.luk > 0);
    assert.ok(!world.drainEvents().some((e) => e.kind === "heal"));
  });

  it("auto-soin : boit la potion la moins chère qui soigne un état coché", () => {
    const { world, p } = setup();
    give(p, "eir_elixir");
    give(p, "sage_infusion");
    world.setAutoEnabled(p.id, true);
    world.setAutoConfig(p.id, { skillOrder: [], supportOrder: [], targets: [], potionBelowPct: null, restBelowPct: null, hunt: { mode: "in_place" }, cureAilments: [...CURABLE_AILMENTS] });
    engine(world).applyAilment(p, "blind", 100, 30_000, null);
    world.step();
    assert.equal(engine(world).hasAilment(p, "blind"), false);
    assert.equal(p.data.inventory.find((i) => i.def === "sage_infusion"), undefined, "infusion bue");
    assert.ok(p.data.inventory.some((i) => i.def === "eir_elixir"), "élixir gardé");
  });

  it("auto-soin : aussi sans auto-combat (jeu à la main) et hors combat", () => {
    const { world, p } = setup();
    give(p, "sage_infusion");
    world.setAutoConfig(p.id, { skillOrder: [], supportOrder: [], targets: [], potionBelowPct: null, restBelowPct: null, hunt: { mode: "in_place" }, cureAilments: ["blind"] });
    engine(world).applyAilment(p, "blind", 100, 30_000, null);
    world.step();
    assert.equal(p.data.autoCombat.enabled, false);
    assert.equal(engine(world).hasAilment(p, "blind"), false);
  });

  it("auto-soin : rien pour un état décoché", () => {
    const { world, p } = setup();
    give(p, "sage_infusion");
    world.setAutoEnabled(p.id, true);
    world.setAutoConfig(p.id, { skillOrder: [], supportOrder: [], targets: [], potionBelowPct: null, restBelowPct: null, hunt: { mode: "in_place" }, cureAilments: ["poison"] });
    engine(world).applyAilment(p, "blind", 100, 30_000, null);
    world.step();
    assert.equal(engine(world).hasAilment(p, "blind"), true);
  });

  it("confusion : une partie des déplacements part au hasard", () => {
    let i = 0;
    const seq = [0.1, 0.25];
    const { world, p } = setup({ rng: () => seq[i++ % seq.length]! });
    engine(world).applyAilment(p, "confusion", 100, 30_000, null);
    const before = { ...p.pos };
    world.queueMove(p.id, 1, { x: 1, y: 0 });
    world.step();
    // Tirage 0,1 < 0,5 : direction au hasard (angle 0,25 × 2π, vers le bas), pas vers la droite.
    assert.ok(p.pos.y > before.y, "le pas a dévié");
  });

  it("monstre boss : insensible", () => {
    const { world, p } = setup({ monsters: true });
    const m = world.allMonsters()[0] as Monster;
    m.type = { ...m.type, boss: true };
    assert.equal(engine(world).applyAilment(m, "stun", 100, 5000, p), false);
  });
});
