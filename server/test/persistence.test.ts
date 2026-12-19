/**
 * Persistance. La conversion objets <-> lignes est testée sans base ; le test PostgreSQL
 * exige une base et est sauté si TEST_DATABASE_URL n'est pas défini.
 * Exemple : $env:TEST_DATABASE_URL = "postgres://mmo:mmo@localhost:5432/mmo"; npm test
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import pg from "pg";
import { jobXpToNext, MAX_JOB_LEVEL } from "../../shared/protocol.ts";
import { addItems, addJobXp, addXp, createItem, raiseAttribute, equip, learnSkill, newCharacterData, switchBuild } from "../src/character.ts";
import { evolveForTest } from "./evolve-helper.ts";
import { newHomun } from "../src/homunculus.ts";
import { MIGRATIONS } from "../src/migrations.ts";
import { itemsToRows, PgCharacterStore, rowsToItems } from "../src/persistence.ts";

function richCharacter() {
  const c = newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "guardian");
  addXp(c, 500);
  // Gardien au métier maximal, une compétence apprise, puis évolution en Rempart (métier 3).
  c.jobs.guardian = { level: MAX_JOB_LEVEL, xp: 0 };
  learnSkill(c, "shield_bash");
  evolveForTest(c, "bulwark");
  addJobXp(c, jobXpToNext("bulwark", 1) + jobXpToNext("bulwark", 2));
  assert.equal(learnSkill(c, "shield_bash"), "ok");
  assert.equal(learnSkill(c, "oak_wall"), "ok");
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
  c.autoCombat = {
    enabled: true,
    config: { skillOrder: ["shield_bash"], supportOrder: ["oak_wall"], targets: ["moss_wight"], potionBelowPct: 25, restBelowPct: 40, hunt: { mode: "radius", tiles: 6 }, cureAilments: [], bosses: "avoid" },
  };
  // Deuxième build (2.20) : la lame du build 1 passe en garde-robe, le build 2 a ses propres points.
  switchBuild(c, 1);
  raiseAttribute(c, "str", 1);
  learnSkill(c, "shield_bash");
  learnSkill(c, "shield_bash");
  c.autoCombat.config.skillOrder = ["shield_bash"];
  return c;
}

describe("persistance : conversion des objets", () => {
  it("inventaire et équipement font l'aller-retour", () => {
    const c = richCharacter();
    const rows = itemsToRows(c);
    assert.equal(rows.length, 7);
    // La lame n'est portée que par le build 1, inactif : garde-robe.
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
    const back = rowsToItems([{ uid: "x", def: "objet_retire", rarity: "common", quantity: 1, stats: null, equipped_slot: null, position: 0, in_storage: false, in_cart: false, worn: false }]);
    assert.deepEqual(back, { inventory: [], equipment: {}, storage: [], wardrobe: [], cart: [] });
  });

  it("objets d'avant la 2.9 : anciens emplacements convertis, bonus aléatoires abandonnés", () => {
    const back = rowsToItems([
      { uid: "h", def: "moss_hood", rarity: "uncommon", quantity: 1, stats: { def: 3, maxHp: 20 }, equipped_slot: "head", position: 0, in_storage: false, in_cart: false, worn: false },
      { uid: "b", def: "linen_tunic", rarity: "common", quantity: 1, stats: { def: 1 }, equipped_slot: "body", position: 1, in_storage: false, in_cart: false, worn: false },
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
      const initial = newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "archer");
      const { record, token } = await store.create("Testeur", initial);
      assert.deepEqual(await store.findByToken(token), record);

      const c = richCharacter();
      await store.save(record.id, c);
      const found = await store.findByToken(token);
      assert.deepEqual(found, { id: record.id, name: "Testeur", data: c });

      // Homoncule (2.21) : relu tel quel.
      c.homun = { ...newHomun("glod"), level: 12, xp: 30, hunger: 40, intimacy: 600, skills: { glod_caprice: 2 }, summoned: false };
      await store.save(record.id, c);
      assert.deepEqual((await store.findByToken(token))!.data.homun, c.homun);

      // Compteurs journaliers (2.25, migration 14) : relus tels quels.
      c.daily = { day: "2026-12-19", bonusMs: 1234, bonusActive: true, firstHits: ["eldklo"] };
      await store.save(record.id, c);
      assert.deepEqual((await store.findByToken(token))!.data.daily, c.daily);

      // Seconde sauvegarde : objets remplacés, pas dupliqués.
      c.inventory.pop();
      await store.save(record.id, c);
      assert.deepEqual((await store.findByToken(token))!.data.inventory, c.inventory);
      assert.equal(await store.findByToken("jeton-inconnu"), null);
    } finally {
      await store.close();
    }
  });

  it("échoppe (2.17) : échange sauvegardé d'un bloc, objet passé à l'acheteur, vendeurs rechargés", async () => {
    const store = await PgCharacterStore.connect(url!);
    try {
      const seller = newCharacterData("town", { x: 5.5, y: 5.5 }, "merchant");
      const tusks = createItem("rime_tusk", { quantity: 5 });
      seller.inventory.push(tusks);
      seller.vending = { title: "Défenses", entries: [{ uid: tusks.uid, quantity: 5, price: 20 }], sales: [], earned: 0 };
      const v = await store.create("Vendeuse", seller);
      const b = await store.create("Client", newCharacterData("town", { x: 6.5, y: 5.5 }, "archer"));
      assert.ok((await store.loadVendors()).some((r) => r.id === v.record.id && r.data.vending?.title === "Défenses"));

      // L'objet entier change de main en gardant son uid : la sauvegarde conjointe ne heurte pas la clé.
      const sellerAfter = structuredClone(seller);
      sellerAfter.inventory = [];
      sellerAfter.vending = undefined;
      sellerAfter.currency = 100;
      const buyerAfter = (await store.findByToken(b.token))!.data;
      buyerAfter.inventory.push(structuredClone(tusks));
      await store.saveMany([
        { id: b.record.id, data: buyerAfter },
        { id: v.record.id, data: sellerAfter },
      ]);
      const vf = (await store.findByToken(v.token))!.data;
      assert.equal(vf.vending, undefined);
      assert.equal(vf.currency, 100);
      assert.ok((await store.findByToken(b.token))!.data.inventory.some((i) => i.uid === tusks.uid));
      assert.ok(!(await store.loadVendors()).some((r) => r.id === v.record.id));
    } finally {
      await store.close();
    }
  });

  it("2.20 : une seule classe relue, trois builds, build actif gardé", async () => {
    const store = await PgCharacterStore.connect(url!);
    try {
      const { record, token } = await store.create("Ancien", newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "archer"));
      const pool = new pg.Pool({ connectionString: url! });
      // Classes en trop (avant la 2.20) et préréglages à l'ancienne (objet par classe) : oubliés.
      await pool.query(
        `UPDATE characters SET jobs = '{"archer": {"level": 12, "xp": 3}, "mage": {"level": 5, "xp": 0}}'::jsonb,
           presets = '{"archer": {"attributes": {"str": 1, "agi": 1, "vit": 1, "int": 1, "dex": 1, "luk": 1}, "skillOrder": [], "equipment": {}}}'::jsonb,
           active_build = 2
         WHERE id = $1`,
        [record.id],
      );
      await pool.end();
      const found = (await store.findByToken(token))!.data;
      assert.equal(found.job, "archer");
      assert.deepEqual(found.jobs, { archer: { level: 12, xp: 3 } });
      assert.equal(found.presets.length, 3);
      assert.equal(found.build, 2);
    } finally {
      await store.close();
    }
  });

  it("comptes : nom unique, mot de passe, blocage, session, personnage unique, jeton de jeu, déconnexion", async () => {
    const store = await PgCharacterStore.connect(url!);
    try {
      const username = `t${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`.slice(0, 20);
      const accountId = (await store.createAccount(username, "empreinte-1"))!;
      assert.ok(accountId > 0);
      assert.equal(await store.createAccount(username, "autre"), null, "nom déjà pris");
      const other = (await store.createAccount(`${username.slice(0, 18)}-b`, "x"))!;
      assert.notEqual(other, accountId);
      assert.equal(await store.accountName(accountId), username);
      assert.equal(await store.findAccountId(username), accountId);
      assert.deepEqual(await store.findLogin(username), { accountId, passwordHash: "empreinte-1", lockedUntil: null });

      // Blocage au 3e échec d'affilée, levé par une connexion réussie ou un nouveau mot de passe.
      await store.recordLoginFailure(accountId, 3, 60_000);
      await store.recordLoginFailure(accountId, 3, 60_000);
      assert.equal((await store.findLogin(username))!.lockedUntil, null);
      await store.recordLoginFailure(accountId, 3, 60_000);
      assert.ok((await store.findLogin(username))!.lockedUntil! > new Date());
      await store.recordLoginSuccess(accountId);
      assert.equal((await store.findLogin(username))!.lockedUntil, null);

      const listed = (await store.listAccounts()).find((a) => a.username === username)!;
      assert.equal(listed.character, null);
      assert.ok(listed.lastLoginAt);

      const session = await store.createSession(accountId, new Date(Date.now() + 60_000));
      assert.equal(await store.findSession(session), accountId);
      assert.equal(await store.findSession("inconnue"), null);
      const expired = await store.createSession(accountId, new Date(Date.now() - 1000));
      assert.equal(await store.findSession(expired), null);

      const data = newCharacterData("town", { x: 3.5, y: 2.5 }, "mage");
      const id = (await store.createForAccount(accountId, "Compte", data, 1))!;
      assert.ok(id > 0);
      assert.equal(await store.createForAccount(accountId, "Second", data, 1), null, "un seul personnage");
      assert.deepEqual(await store.listCharacters(accountId), [{ id, name: "Compte", level: 1, job: "mage", zone: "town" }]);

      assert.equal(await store.issuePlayToken(session, other, id), null, "pas le personnage d'un autre compte");
      const play = (await store.issuePlayToken(session, accountId, id))!;
      assert.equal((await store.findByToken(play))?.id, id);
      const replaced = (await store.issuePlayToken(session, accountId, id))!;
      assert.equal(await store.findByToken(play), null, "jeton précédent de la session remplacé");
      assert.equal((await store.findByToken(replaced))?.data.job, "mage");

      // Changement de mot de passe : seule la session gardée survit.
      const kept = await store.createSession(accountId, new Date(Date.now() + 60_000));
      await store.setPassword(accountId, "empreinte-2", kept);
      assert.equal(await store.passwordHashOf(accountId), "empreinte-2");
      assert.equal(await store.findSession(kept), accountId);
      assert.equal(await store.findSession(session), null);
      assert.equal(await store.findByToken(replaced), null, "jetons de jeu morts avec la session");

      await store.deleteSession(kept);
      assert.equal(await store.findSession(kept), null);

      assert.equal(await store.deleteAccount(username), true);
      assert.equal(await store.findLogin(username), null);
      assert.deepEqual(await store.listCharacters(accountId), [], "personnage supprimé avec le compte");
      await store.deleteAccount(`${username.slice(0, 18)}-b`);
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
