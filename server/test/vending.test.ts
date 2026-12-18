/**
 * Contrat 2.17 : échoppe de joueur (ouverture, achat, fermeture, vendeur hors ligne, sauvegarde conjointe).
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PROTOCOL_VERSION, VENDING, type Vec2 } from "../../shared/protocol.ts";
import { collides } from "../../shared/simulation.ts";
import { createItem, starterCharacterData, type CharacterData } from "../src/character.ts";
import { ZONES } from "../src/content/zones.ts";
import { GameServer, silentLogger } from "../src/gateway.ts";
import { parseVending } from "../src/persistence.ts";
import { parseClientMessage } from "../src/validate.ts";
import { World } from "../src/world.ts";
import { distance, zoneFromDef, type Zone } from "../src/zone.ts";
import { is, MemoryCharacterStore, TestClient } from "./helpers.ts";

const town = zoneFromDef(ZONES.find((z) => z.id === "town")!);
const NOW = Date.UTC(2026, 11, 18, 21, 0, 0);
const settle = () => new Promise((r) => setTimeout(r, 30));

/** Cases libres, loin des PNJ et des portes. */
function freeSpots(zone: Zone): Vec2[] {
  const out: Vec2[] = [];
  for (let y = 1; y < zone.info.height; y++) {
    for (let x = 1; x < zone.info.width; x++) {
      const p = { x: x + 0.5, y: y + 0.5 };
      if (collides(zone.info, p)) continue;
      if (zone.npcs.some((n) => distance(n.pos, p) < VENDING.clearance + 1)) continue;
      if (zone.gates.some((g) => distance(g.center, p) < VENDING.clearance + 1)) continue;
      out.push(p);
    }
  }
  return out;
}

const SPOT = freeSpots(town).find((p) => freeSpots(town).some((q) => distance(p, q) >= 2 && distance(p, q) <= 3))!;
const NEAR = freeSpots(town).find((q) => distance(SPOT, q) >= 2 && distance(SPOT, q) <= 3)!;

function character(pos: Vec2, currency = 0): CharacterData {
  const data = starterCharacterData("town", pos, "merchant");
  data.currency = currency;
  return data;
}

function setup() {
  const world = new World(town, { rng: () => 0.1, now: () => NOW });
  const vendorData = character(SPOT);
  const tusks = createItem("rime_tusk", { quantity: 10 });
  const hood = createItem("moss_hood");
  vendorData.inventory.push(tusks, hood);
  const vendor = world.addPlayer({ characterId: 1, name: "Vendeur", data: vendorData });
  const buyer = world.addPlayer({ characterId: 2, name: "Acheteur", data: character(NEAR, 1000) });
  return { world, vendor, buyer, tusks, hood };
}

describe("échoppe : ouverture", () => {
  it("ouvre assis, coupe l'auto-combat, affiche l'enseigne et l'état propre", () => {
    const { world, vendor, tusks, hood } = setup();
    world.setAutoEnabled(vendor.id, true);
    assert.equal(
      world.vendOpen(vendor.id, "  Défenses pas chères ", [
        { item: tusks.uid, quantity: 6, price: 15 },
        { item: hood.uid, quantity: 1, price: 200 },
      ]),
      "ok",
    );
    assert.equal(vendor.sitting, true);
    assert.equal(vendor.data.autoCombat.enabled, false);
    const e = world.snapshot().find((x) => x.id === vendor.id)!;
    assert.equal(e.vending, "Défenses pas chères");
    assert.equal(e.sitting, true);
    const self = world.selfState(vendor, NOW);
    assert.equal(self.vending?.title, "Défenses pas chères");
    assert.deepEqual(self.vending?.entries.map((x) => [x.item.uid, x.item.quantity, x.price]), [
      [tusks.uid, 6, 15],
      [hood.uid, 1, 200],
    ]);
    assert.equal(world.vendOpen(vendor.id, "Encore", [{ item: tusks.uid, quantity: 1, price: 1 }]), "vending");
  });

  it("refuse objets absents, doublons, quantités, prix, titres hors bornes et trop de lignes", () => {
    const { world, vendor, tusks } = setup();
    const ok = { item: tusks.uid, quantity: 1, price: 1 };
    assert.equal(world.vendOpen(vendor.id, "X", [{ ...ok, item: "inconnu" }]), "invalid_item");
    assert.equal(world.vendOpen(vendor.id, "X", [ok, ok]), "invalid_item");
    assert.equal(world.vendOpen(vendor.id, "X", [{ ...ok, quantity: 11 }]), "invalid_item");
    assert.equal(world.vendOpen(vendor.id, "X", [{ ...ok, quantity: 0 }]), "invalid_item");
    assert.equal(world.vendOpen(vendor.id, "X", [{ ...ok, price: 0 }]), "invalid_item");
    assert.equal(world.vendOpen(vendor.id, "X", [{ ...ok, price: VENDING.priceMax + 1 }]), "invalid_item");
    assert.equal(world.vendOpen(vendor.id, "   ", [ok]), "invalid_item");
    assert.equal(world.vendOpen(vendor.id, "x".repeat(VENDING.titleMax + 1), [ok]), "invalid_item");
    assert.equal(world.vendOpen(vendor.id, "X", []), "invalid_item");
    // Un objet porté n'est pas dans l'inventaire.
    assert.equal(world.vendOpen(vendor.id, "X", [{ ...ok, item: vendor.data.equipment.weapon!.uid }]), "invalid_item");
    assert.equal(vendor.data.vending, undefined);
  });

  it("refuse près d'un PNJ, d'une porte ou d'une autre échoppe, et en combat", () => {
    const { world, vendor, buyer, tusks } = setup();
    const line = [{ item: tusks.uid, quantity: 1, price: 1 }];
    vendor.pos = { ...town.npcs[0]!.pos, x: town.npcs[0]!.pos.x + 1 };
    assert.equal(world.vendOpen(vendor.id, "X", line), "too_close");
    vendor.pos = { ...SPOT };
    const potion = buyer.data.inventory[0]!;
    assert.equal(world.vendOpen(buyer.id, "Voisin", [{ item: potion.uid, quantity: 1, price: 5 }]), "ok");
    assert.equal(world.vendOpen(vendor.id, "X", line), "too_close");
    world.vendClose(buyer.id);
    vendor.lastDamagedAt = world.time;
    assert.equal(world.vendOpen(vendor.id, "X", line), "in_combat");
  });
});

describe("échoppe : achat", () => {
  it("achat partiel : monnaie, objets (nouvel uid), ventes et vend_shop à l'acheteur", () => {
    const { world, vendor, buyer, tusks } = setup();
    world.vendOpen(vendor.id, "Défenses", [{ item: tusks.uid, quantity: 6, price: 15 }]);
    world.drainOutbox();
    assert.equal(world.vendBrowse(buyer.id, vendor.id), "ok");
    const shop = world.drainOutbox().find((m) => m.to === buyer.id && m.msg.t === "vend_shop");
    assert.ok(shop);
    assert.equal(world.vendBuy(buyer.id, vendor.id, tusks.uid, 4, 15), "ok");
    assert.equal(buyer.data.currency, 1000 - 60);
    assert.equal(vendor.data.currency, 60);
    assert.equal(vendor.data.inventory.find((i) => i.uid === tusks.uid)!.quantity, 6);
    const got = buyer.data.inventory.find((i) => i.def === "rime_tusk")!;
    assert.equal(got.quantity, 4);
    assert.notEqual(got.uid, tusks.uid);
    assert.deepEqual(vendor.data.vending!.entries, [{ uid: tusks.uid, quantity: 2, price: 15 }]);
    assert.equal(vendor.data.vending!.earned, 60);
    assert.deepEqual(vendor.data.vending!.sales, [{ buyer: "Acheteur", name: tusks.name, quantity: 4, price: 15, at: NOW }]);
    const out = world.drainOutbox();
    assert.ok(out.some((m) => m.to === vendor.id && m.msg.t === "vend_sold"));
    const again = out.find((m) => m.to === buyer.id && m.msg.t === "vend_shop");
    assert.ok(again && again.msg.t === "vend_shop" && again.msg.entries[0]!.item.quantity === 2);
  });

  it("refus : prix différent, quantité en trop, monnaie, distance, soi-même, vendeur sans échoppe", () => {
    const { world, vendor, buyer, tusks } = setup();
    assert.equal(world.vendBuy(buyer.id, vendor.id, tusks.uid, 1, 15), "invalid_target");
    world.vendOpen(vendor.id, "Défenses", [{ item: tusks.uid, quantity: 6, price: 300 }]);
    assert.equal(world.vendBuy(buyer.id, vendor.id, tusks.uid, 1, 299), "invalid_item");
    assert.equal(world.vendBuy(buyer.id, vendor.id, tusks.uid, 7, 300), "invalid_item");
    assert.equal(world.vendBuy(buyer.id, vendor.id, tusks.uid, 4, 300), "not_enough_currency");
    assert.equal(world.vendBuy(vendor.id, vendor.id, tusks.uid, 1, 300), "vending");
    buyer.pos = { x: SPOT.x + VENDING.range + 1, y: SPOT.y };
    assert.equal(world.vendBuy(buyer.id, vendor.id, tusks.uid, 1, 300), "too_far");
    assert.equal(world.vendBrowse(buyer.id, vendor.id), "too_far");
    assert.equal(buyer.data.currency, 1000);
  });

  it("tout vendu : l'échoppe ferme (sold_out) et le vendeur se relève", () => {
    const { world, vendor, buyer, hood } = setup();
    world.vendOpen(vendor.id, "Capuche", [{ item: hood.uid, quantity: 1, price: 200 }]);
    world.vendBrowse(buyer.id, vendor.id);
    world.drainOutbox();
    assert.equal(world.vendBuy(buyer.id, vendor.id, hood.uid, 1, 200), "ok");
    assert.equal(vendor.data.vending, undefined);
    assert.equal(vendor.sitting, false);
    const closed = world.drainOutbox().filter((m) => m.msg.t === "vend_closed");
    assert.deepEqual(closed.map((m) => m.to).sort(), [buyer.id, vendor.id].sort());
    assert.ok(closed.every((m) => m.msg.t === "vend_closed" && m.msg.reason === "sold_out"));
  });

  it("la mort du vendeur ferme l'échoppe ; un vendeur hors ligne quitte alors le monde", () => {
    const { world, vendor, tusks } = setup();
    world.vendOpen(vendor.id, "Défenses", [{ item: tusks.uid, quantity: 1, price: 1 }]);
    world.setOffline(vendor.id, true);
    (world as unknown as { killPlayer(p: unknown, s: string): void }).killPlayer(vendor, "m1");
    assert.equal(vendor.data.vending, undefined);
    assert.deepEqual(world.drainDepartures(), [vendor.id]);
    assert.ok(world.drainOutbox().some((m) => m.msg.t === "vend_closed" && m.msg.reason === "died"));
  });

  it("vendeur immobile : un move n'a pas d'effet", () => {
    const { world, vendor, tusks } = setup();
    world.vendOpen(vendor.id, "Défenses", [{ item: tusks.uid, quantity: 1, price: 1 }]);
    const before = { ...vendor.pos };
    world.queueMove(vendor.id, 1, { x: 1, y: 0 });
    world.step();
    assert.deepEqual(vendor.pos, before);
    assert.equal(vendor.sitting, true);
  });
});

describe("échoppe : sauvegarde et validation", () => {
  it("parseVending ne garde que les lignes dont l'objet est encore là", () => {
    const tusks = createItem("rime_tusk", { quantity: 3 });
    const raw = { title: "T", entries: [{ uid: tusks.uid, quantity: 3, price: 5 }, { uid: "parti", quantity: 1, price: 5 }], sales: [], earned: 7 };
    assert.deepEqual(parseVending(raw, [tusks])?.entries, [{ uid: tusks.uid, quantity: 3, price: 5 }]);
    assert.equal(parseVending({ ...raw, entries: [{ uid: "parti", quantity: 1, price: 5 }] }, [tusks]), undefined);
    assert.equal(parseVending(null, [tusks]), undefined);
  });

  it("formes des messages", () => {
    assert.ok(parseClientMessage(JSON.stringify({ t: "vend_open", title: "T", entries: [{ item: "u1", quantity: 1, price: 5 }] })).ok);
    assert.ok(parseClientMessage(JSON.stringify({ t: "vend_close" })).ok);
    assert.ok(parseClientMessage(JSON.stringify({ t: "vend_browse", vendor: "p1" })).ok);
    assert.ok(parseClientMessage(JSON.stringify({ t: "vend_buy", vendor: "p1", item: "u1", quantity: 2, price: 5 })).ok);
    const tooMany = Array.from({ length: VENDING.slots + 1 }, (_, i) => ({ item: `u${i}`, quantity: 1, price: 1 }));
    assert.ok(!parseClientMessage(JSON.stringify({ t: "vend_open", title: "T", entries: tooMany })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "vend_open", title: "T", entries: [{ item: "u1", quantity: 1 }] })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "vend_buy", vendor: "p1", item: "u1", quantity: 0, price: 5 })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "vend_buy", vendor: "p1", item: "u1", quantity: 1, price: 0 })).ok);
  });
});

describe("échoppe : passerelle (hors ligne, reprise, redémarrage)", () => {
  let server: GameServer;
  let store: MemoryCharacterStore;
  let port: number;
  const clients: TestClient[] = [];

  async function join(token: string) {
    const c = await TestClient.connect(port);
    clients.push(c);
    c.send({ t: "hello", protocol: PROTOCOL_VERSION, name: "Joueur", token });
    const welcome = await c.waitFor(is("welcome"));
    return { c, welcome };
  }

  before(async () => {
    store = new MemoryCharacterStore();
    server = new GameServer({ port: 0, store, logger: silentLogger, allowGuests: true, spawnMonsters: false, manualTicks: true });
    port = await server.start();
  });

  after(async () => {
    for (const c of clients) c.close();
    await server.stop();
  });

  it("le vendeur se déconnecte, l'échoppe reste ; achat sauvegardé d'un bloc ; reprise à la reconnexion", async () => {
    const vData = character(SPOT);
    const tusks = createItem("rime_tusk", { quantity: 5 });
    vData.inventory.push(tusks);
    const v = await store.create("Vendeuse", vData);
    const b = await store.create("Client", character(NEAR, 500));

    const { c: vc, welcome: vw } = await join(v.token);
    vc.send({ t: "vend_open", title: "Défenses", entries: [{ item: tusks.uid, quantity: 5, price: 20 }] });
    // Un ordre interdit pendant l'échoppe est refusé.
    vc.send({ t: "sit", sitting: false });
    const refused = await vc.waitFor((m): m is Extract<typeof m, { t: "rejected" }> => m.t === "rejected" && m.action === "sit");
    assert.equal(refused.reason, "vending");
    vc.close();
    await vc.waitClose();
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(store.byId(v.record.id)!.data.vending, "échoppe sauvegardée à la déconnexion");

    const { c: bc } = await join(b.token);
    server.runTick();
    server.runTick();
    const snap = await bc.waitFor(is("snapshot"));
    const seller = snap.entities.find((e) => e.id === vw.you)!;
    assert.equal(seller.vending, "Défenses");
    assert.equal(seller.offline, true);

    bc.send({ t: "vend_browse", vendor: vw.you });
    await settle();
    server.runTick();
    const shop = await bc.waitFor(is("vend_shop"));
    assert.equal(shop.entries[0]!.price, 20);
    bc.send({ t: "vend_buy", vendor: vw.you, item: tusks.uid, quantity: 2, price: 20 });
    await settle();
    server.runTick();
    await bc.waitFor((m): m is Extract<typeof m, { t: "inventory" }> => m.t === "inventory" && m.items.some((i) => i.def === "rime_tusk"));
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(store.groupSaves.at(-1)!.sort(), [v.record.id, b.record.id].sort());
    assert.equal(store.byId(b.record.id)!.data.currency, 460);
    assert.equal(store.byId(v.record.id)!.data.currency, 40);

    // Reconnexion du vendeur : même personnage, échoppe ouverte, ventes faites en son absence.
    const { welcome: back } = await join(v.token);
    assert.equal(back.you, vw.you);
    assert.equal(back.self.vending?.entries[0]!.item.quantity, 3);
    assert.deepEqual(back.self.vending?.sales.map((s) => [s.buyer, s.quantity]), [["Client", 2]]);
    assert.equal(back.self.sitting, true);
    server.runTick();
    server.runTick();
    const snap2 = await bc.waitFor((m): m is Extract<typeof m, { t: "snapshot" }> => m.t === "snapshot" && !m.entities.find((e) => e.id === vw.you)?.offline, { fromIndex: bc.received.length - 1 });
    assert.equal(snap2.entities.filter((e) => e.id === vw.you).length, 1);
  });

  it("au redémarrage, les échoppes sauvegardées reviennent hors ligne", async () => {
    const vData = character(SPOT);
    const hood = createItem("moss_hood");
    vData.inventory.push(hood);
    vData.vending = { title: "Capuche", entries: [{ uid: hood.uid, quantity: 1, price: 99 }], sales: [], earned: 0 };
    const store2 = new MemoryCharacterStore();
    const rec = await store2.create("Absente", vData);
    const server2 = new GameServer({ port: 0, store: store2, logger: silentLogger, allowGuests: true, spawnMonsters: false, manualTicks: true });
    await server2.start();
    try {
      const world = server2.worlds.get("town")!;
      const p = world.getPlayer(World.playerEntityId(rec.record.id))!;
      assert.ok(p, "vendeur remis en jeu");
      assert.equal(p.offline, true);
      assert.equal(world.snapshot().find((e) => e.id === p.id)?.vending, "Capuche");
    } finally {
      await server2.stop();
    }
  });
});
