/**
 * Persistance. La conversion objets <-> lignes est testée sans base ; le test PostgreSQL
 * exige une base et est sauté si TEST_DATABASE_URL n'est pas défini.
 * Exemple : $env:TEST_DATABASE_URL = "postgres://mmo:mmo@localhost:5432/mmo"; npm test
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addItems, addXp, createItem, raiseAttribute, equip, newCharacterData, switchBuild } from "../src/character.ts";
import { MIGRATIONS } from "../src/migrations.ts";
import { itemsToRows, PgCharacterStore, rowsToItems } from "../src/persistence.ts";

function richCharacter() {
  const c = newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "bulwark");
  addXp(c, 500);
  raiseAttribute(c, "vit", 2);
  // Lame raffinée +5, forgée (éclat, forgeron), avec un affixe et une âme enchâssée.
  const blade = createItem("ash_blade", {
    state: { refine: 5, affixes: [{ stat: "str", value: 2, rarity: "uncommon" }], souls: ["soul_iron_wolf", null], stars: 1, crafter: "Sigrid" },
  });
  addItems(c, [
    createItem("glowmoss_tuft", { quantity: 4 }),
    blade,
    createItem("moss_hood"),
    createItem("soul_moss_wight"),
    createItem("mead_sip", { quantity: 7 }),
  ]);
  c.currency = 1234;
  c.huntCurrency = 56;
  c.hunts = { moss_wight: { kills: 12, cycles: 2 }, rime_boar: { kills: 3, cycles: 0 } };
  equip(c, blade.uid);
  c.storage = [createItem("rime_tusk", { quantity: 9 }), createItem("moss_hood", { slotted: true })];
  c.quests = {
    day: "2026-12-16",
    list: [
      { id: "2026-12-16-1", monsterType: "moss_wight", kills: 30, claimed: true, level: 3 },
      { id: "2026-12-16-2", monsterType: "rime_boar", kills: 12, claimed: false, level: 3 },
    ],
    taken: true,
    auto: true,
  };
  c.autoCombat = { enabled: true, config: { skillOrder: ["shield_bash"], targets: ["moss_wight"], potionBelowPct: 25, restBelowPct: 40 } };
  // Second build : la lame du Rempart passe en garde-robe, le Fils du tonnerre a ses propres points.
  switchBuild(c, "thunder");
  raiseAttribute(c, "str", 1);
  c.autoCombat.config.skillOrder = ["thunder_hammer"];
  return c;
}

describe("persistance : conversion des objets", () => {
  it("inventaire et équipement font l'aller-retour", () => {
    const c = richCharacter();
    const rows = itemsToRows(c);
    assert.equal(rows.length, 7);
    // La lame n'est portée que par le Rempart, build inactif : garde-robe.
    assert.equal(rows.filter((r) => r.equipped_slot === "weapon").length, 0);
    assert.equal(rows.filter((r) => r.worn).length, 1);
    assert.equal(rows.filter((r) => r.in_storage).length, 2);
    const back = rowsToItems(JSON.parse(JSON.stringify(rows)));
    assert.deepEqual(back.inventory, c.inventory);
    assert.deepEqual(back.equipment, c.equipment);
    assert.deepEqual(back.storage, c.storage);
    assert.deepEqual(back.wardrobe, c.wardrobe);
  });

  it("un objet dont la définition a disparu est ignoré", () => {
    const back = rowsToItems([{ uid: "x", def: "objet_retire", rarity: "common", quantity: 1, stats: null, equipped_slot: null, position: 0, in_storage: false, worn: false }]);
    assert.deepEqual(back, { inventory: [], equipment: {}, storage: [], wardrobe: [] });
  });

  it("objets d'avant la 2.9 : anciens emplacements convertis, bonus aléatoires abandonnés", () => {
    const back = rowsToItems([
      { uid: "h", def: "moss_hood", rarity: "uncommon", quantity: 1, stats: { def: 3, maxHp: 20 }, equipped_slot: "head", position: 0, in_storage: false, worn: false },
      { uid: "b", def: "linen_tunic", rarity: "common", quantity: 1, stats: { def: 1 }, equipped_slot: "body", position: 1, in_storage: false, worn: false },
    ]);
    assert.equal(back.equipment.head_top?.uid, "h");
    assert.equal(back.equipment.armor?.uid, "b");
    assert.deepEqual(back.equipment.head_top?.equip?.affixes, []);
    assert.equal(back.equipment.head_top?.equip?.refine, 0);
  });

  it("migrations numérotées sans trou ni doublon", () => {
    MIGRATIONS.forEach((m, i) => assert.equal(m.version, i + 1));
  });
});

const url = process.env.TEST_DATABASE_URL;

describe("stockage PostgreSQL", { skip: url ? false : "TEST_DATABASE_URL non défini" }, () => {
  it("crée, retrouve par jeton et sauvegarde un personnage complet", async () => {
    const store = await PgCharacterStore.connect(url!);
    try {
      const initial = newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "hunter");
      const { record, token } = await store.create("Testeur", initial);
      assert.deepEqual(await store.findByToken(token), record);

      const c = richCharacter();
      await store.save(record.id, c);
      const found = await store.findByToken(token);
      assert.deepEqual(found, { id: record.id, name: "Testeur", data: c });

      // Seconde sauvegarde : objets remplacés, pas dupliqués.
      c.inventory.pop();
      await store.save(record.id, c);
      assert.deepEqual((await store.findByToken(token))!.data.inventory, c.inventory);
      assert.equal(await store.findByToken("jeton-inconnu"), null);
    } finally {
      await store.close();
    }
  });

  it("les migrations sont idempotentes (seconde connexion)", async () => {
    const a = await PgCharacterStore.connect(url!);
    await a.close();
    const b = await PgCharacterStore.connect(url!);
    await b.close();
  });
});
