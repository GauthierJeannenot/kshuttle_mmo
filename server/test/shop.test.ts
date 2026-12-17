/**
 * Contrat 2.2 : potions (`use_item`, potion automatique) et boutique (`buy`).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LIMITS } from "../../shared/protocol.ts";
import { createItem, newCharacterData } from "../src/character.ts";
import { config } from "../src/config.ts";
import { ITEMS_BY_ID, POTION_COOLDOWN_MS } from "../src/content/items.ts";
import { SHOP, shopOffers } from "../src/content/shop.ts";
import { World, type Monster } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";

const MAP = ["########", "#P.w...#", "#......#", "########"];
const zone = zoneFromMap("t", "Test", MAP, { w: "moss_wight" });

function setup(options: { monsters?: boolean; level?: number } = {}) {
  const world = new World(zone, { rng: () => 0.1, spawnMonsters: options.monsters ?? false });
  const data = newCharacterData("t", zone.playerSpawn, "hunter");
  data.level = options.level ?? 1;
  const p = world.addPlayer({ characterId: 1, name: "J1", data });
  return { world, p };
}

function give(p: { data: { inventory: unknown[] } }, def: string, quantity = 1) {
  const item = createItem(def, { quantity });
  (p.data.inventory as ReturnType<typeof createItem>[]).push(item);
  return item;
}

function ticks(world: World, n: number) {
  for (let i = 0; i < n; i++) world.step();
}

describe("potions", () => {
  it("use_item soigne, consomme une unité, lance la recharge des potions sans recharge globale", () => {
    const { world, p } = setup({ level: 20 });
    const potion = give(p, "mead_sip", 2);
    p.hp = 3;
    p.lastDamagedAt = world.time; // pas de régénération pendant le test
    assert.equal(world.useItem(p.id, potion.uid), "ok");
    assert.equal(p.hp, 103);
    assert.equal(p.data.inventory[0]!.quantity, 1);
    assert.ok(p.inventoryDirty && p.selfDirty);
    assert.equal(p.globalCooldownUntil, 0);
    const self = world.selfState(p, 1_000_000);
    assert.equal(self.itemCooldownUntil, 1_000_000 + POTION_COOLDOWN_MS);
    const ev = world.drainEvents().find((e) => e.kind === "heal");
    assert.deepEqual(ev, { t: "event", kind: "heal", target: p.id, source: p.id, amount: 100, item: "mead_sip" });
    assert.equal(world.useItem(p.id, potion.uid), "cooldown");
    ticks(world, (POTION_COOLDOWN_MS / 1000) * 20 + 1);
    p.hp = 10;
    assert.equal(world.useItem(p.id, potion.uid), "ok");
    assert.equal(p.data.inventory.length, 0, "pile vide retirée");
  });

  it("le soin ne dépasse pas les PV max", () => {
    const { world, p } = setup();
    const potion = give(p, "mead_horn", 1);
    p.data.level = 10;
    p.hp = world.maxHpOf(p) - 5;
    assert.equal(world.useItem(p.id, potion.uid), "ok");
    assert.equal(p.hp, world.maxHpOf(p));
    assert.equal(world.drainEvents().find((e) => e.kind === "heal")?.amount, 5);
  });

  it("refus : objet absent, non consommable, niveau requis, mort", () => {
    const { world, p } = setup();
    assert.equal(world.useItem(p.id, "inconnu"), "invalid_item");
    const moss = give(p, "glowmoss_tuft");
    assert.equal(world.useItem(p.id, moss.uid), "invalid_item");
    const horn = give(p, "mead_horn");
    assert.equal(world.useItem(p.id, horn.uid), "not_unlocked");
    const sip = give(p, "mead_sip");
    p.respawnAt = world.time + 5;
    assert.equal(world.useItem(p.id, sip.uid), "dead");
  });

  it("potion automatique : sous le seuil, en combat comme hors combat, la plus forte utilisable", () => {
    const { world, p } = setup({ monsters: true, level: 12 });
    give(p, "mead_sip", 3);
    give(p, "mead_horn", 3);
    give(p, "heidrun_mead", 3); // niveau 20 requis : ignorée
    const m = world.allMonsters()[0] as Monster;
    world.setAutoEnabled(p.id, true);
    world.setAutoConfig(p.id, { skillOrder: [], supportOrder: [], targets: [], potionBelowPct: 40, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    const maxHp = world.maxHpOf(p);
    p.hp = maxHp * 0.3;
    assert.equal(m.aggroTarget, null);
    world.step();
    const heal = world.drainEvents().find((e) => e.kind === "heal");
    assert.equal(heal?.kind === "heal" ? heal.item : undefined, "mead_horn", "aucun monstre ne l'attaque : la potion part quand même");
    assert.equal(p.data.inventory.find((i) => i.def === "mead_horn")?.quantity, 2);

    m.aggroTarget = p.id;
    m.nextAttackAt = Infinity;
    p.hp = maxHp * 0.3;
    world.step();
    assert.equal(world.drainEvents().filter((e) => e.kind === "heal").length, 0, "recharge en cours");
  });

  it("potion automatique : aussi sans auto-combat (jeu à la main), jamais à 0 % ni désactivée", () => {
    const { world, p } = setup({ monsters: true });
    give(p, "mead_sip", 3);
    world.setAutoConfig(p.id, { skillOrder: [], supportOrder: [], targets: [], potionBelowPct: null, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    p.hp = 10;
    world.step();
    assert.equal(world.drainEvents().filter((e) => e.kind === "heal").length, 0, "désactivée : jamais");
    world.setAutoConfig(p.id, { skillOrder: [], supportOrder: [], targets: [], potionBelowPct: 0, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    p.hp = 1;
    world.step();
    assert.equal(world.drainEvents().filter((e) => e.kind === "heal").length, 0, "0 % : jamais");
    assert.equal(p.data.autoCombat.enabled, false);
    world.setAutoConfig(p.id, { skillOrder: [], supportOrder: [], targets: [], potionBelowPct: 50, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    p.hp = 10;
    world.step();
    const heal = world.drainEvents().find((e) => e.kind === "heal");
    assert.equal(heal?.kind === "heal" ? heal.item : undefined, "mead_sip", "auto-combat coupé : la potion part quand même");
  });
});

describe("boutique", () => {
  it("les offres sont des consommables du contenu, avec description et niveau requis", () => {
    const offers = shopOffers();
    assert.equal(offers.length, SHOP.length);
    for (const o of offers) {
      const def = ITEMS_BY_ID.get(o.item);
      assert.equal(def?.kind, "consumable");
      assert.ok(o.price > 0 && o.description.length > 0);
    }
  });

  it("buy débite la monnaie et empile les potions", () => {
    const { world, p } = setup();
    p.data.currency = 1000;
    const price = SHOP.find((e) => e.item === "mead_sip")!.price;
    assert.equal(world.buy(p.id, "mead_sip", 5), "ok");
    assert.equal(world.buy(p.id, "mead_sip", 3), "ok");
    assert.equal(p.data.currency, 1000 - 8 * price);
    assert.equal(p.data.inventory.length, 1);
    assert.equal(p.data.inventory[0]!.quantity, 8);
    assert.ok(p.data.inventory[0]!.description?.includes("100 PV"));
  });

  it("refus : pas en boutique, quantité hors bornes, pas assez de monnaie, inventaire plein, mort", () => {
    const { world, p } = setup();
    p.data.currency = 50;
    assert.equal(world.buy(p.id, "glowmoss_tuft", 1), "invalid_item");
    assert.equal(world.buy(p.id, "mead_sip", 0), "invalid_item");
    assert.equal(world.buy(p.id, "mead_sip", LIMITS.buyMax + 1), "invalid_item");
    assert.equal(world.buy(p.id, "heidrun_mead", 1), "not_enough_currency");
    assert.equal(p.data.currency, 50);
    for (let i = 0; i < config.player.inventorySlots; i++) give(p, "ash_blade");
    assert.equal(world.buy(p.id, "mead_sip", 1), "inventory_full");
    assert.equal(p.data.currency, 50, "rien n'est débité");
    p.respawnAt = world.time + 5;
    assert.equal(world.buy(p.id, "mead_sip", 1), "dead");
  });

  it("inventaire plein mais pile existante : l'achat passe", () => {
    const { world, p } = setup();
    p.data.currency = 50;
    give(p, "mead_sip");
    for (let i = 1; i < config.player.inventorySlots; i++) give(p, "ash_blade");
    assert.equal(world.buy(p.id, "mead_sip", 2), "ok");
    assert.equal(p.data.inventory[0]!.quantity, 3);
  });
});

