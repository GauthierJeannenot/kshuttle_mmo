/**
 * Persistance. La conversion objets <-> lignes est testée sans base ; le test PostgreSQL
 * exige une base et est sauté si TEST_DATABASE_URL n'est pas défini.
 * Exemple : $env:TEST_DATABASE_URL = "postgres://mmo:mmo@localhost:5432/mmo"; npm test
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import pg from "pg";
import { jobXpToNext, MAX_JOB_LEVEL } from "../../shared/protocol.ts";
import { addItems, addJobXp, addXp, createItem, raiseAttribute, equip, evolve, learnSkill, newCharacterData } from "../src/character.ts";
import { MIGRATIONS } from "../src/migrations.ts";
import { itemsToRows, PgCharacterStore, rowsToItems } from "../src/persistence.ts";

function richCharacter() {
  const c = newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "guardian");
  addXp(c, 500);
  // Gardien au métier maximal, une compétence apprise, puis évolution en Rempart (métier 3).
  c.jobs.guardian = { level: MAX_JOB_LEVEL, xp: 0 };
  learnSkill(c, "shield_bash");
  evolve(c, "bulwark");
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
  // Seconde évolution : la lame du Rempart passe en garde-robe, le Fils du tonnerre a ses propres points.
  evolve(c, "thunder");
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
    // La lame n'est portée que par le Rempart, classe inactive : garde-robe.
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
      const initial = newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "archer");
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

  it("personnage d'avant les métiers : son build devient l'évolution du même nom", async () => {
    const store = await PgCharacterStore.connect(url!);
    try {
      const { record, token } = await store.create("Ancien", newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "archer"));
      const pool = new pg.Pool({ connectionString: url! });
      await pool.query(
        `UPDATE characters SET jobs = '{}'::jsonb, skills = '{}'::jsonb, build = 'hunter',
           presets = '{"hunter": {"attributes": {"str": 1, "agi": 1, "vit": 1, "int": 1, "dex": 1, "luk": 1}, "skillOrder": ["ullr_shot"], "equipment": {}},
                       "volva": {"attributes": {"str": 1, "agi": 1, "vit": 1, "int": 1, "dex": 1, "luk": 1}, "skillOrder": [], "equipment": {}}}'::jsonb,
           auto_config = jsonb_set(auto_config, '{skillOrder}', '["ullr_shot"]'::jsonb)
         WHERE id = $1`,
        [record.id],
      );
      await pool.end();
      const found = (await store.findByToken(token))!.data;
      assert.equal(found.job, "hunter");
      assert.deepEqual(found.jobs, { archer: { level: MAX_JOB_LEVEL, xp: 0 }, hunter: { level: 1, xp: 0 } });
      assert.deepEqual(found.skills, { base: {}, evolution: {} });
      assert.deepEqual(found.autoCombat.config.skillOrder, []);
      assert.deepEqual(Object.keys(found.presets), ["hunter"], "build non repris (Völva) oublié");
      assert.deepEqual(found.autoCombat.config.hunt, { mode: "zone" });
    } finally {
      await store.close();
    }
  });

  it("classe inconnue (filet de sécurité) : le personnage repart en gardien, objets et niveau gardés", async () => {
    const store = await PgCharacterStore.connect(url!);
    try {
      const data = newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "guardian");
      const axe = createItem("boarding_axe");
      data.inventory.push(axe);
      const { record, token } = await store.create("Marchand", data);
      const pool = new pg.Pool({ connectionString: url! });
      await pool.query(
        `UPDATE characters SET level = 12, currency = 345, role = 'merchant', build = 'smith',
           jobs = '{"merchant": {"level": 41, "xp": 0}, "smith": {"level": 7, "xp": 12}}'::jsonb,
           skills = '{"base": {"pack_mule": 3}, "evolution": {"weapon_lore": 2}}'::jsonb,
           presets = '{"smith": {"attributes": {"str": 1, "agi": 1, "vit": 1, "int": 1, "dex": 1, "luk": 1}, "skillOrder": ["gold_strike"], "equipment": {}}}'::jsonb,
           auto_config = jsonb_set(auto_config, '{skillOrder}', '["gold_strike"]'::jsonb)
         WHERE id = $1`,
        [record.id],
      );
      await pool.end();
      const found = (await store.findByToken(token))!.data;
      assert.equal(found.job, "guardian");
      assert.deepEqual(found.jobs, { guardian: { level: 1, xp: 0 } });
      assert.deepEqual(found.skills, { base: {}, evolution: {} });
      assert.deepEqual(found.autoCombat.config.skillOrder, []);
      assert.deepEqual(Object.keys(found.presets), []);
      assert.equal(found.level, 12);
      assert.equal(found.currency, 345);
      assert.ok(found.inventory.some((i) => i.uid === axe.uid), "objets gardés");
    } finally {
      await store.close();
    }
  });

  it("migration 9 : supprime les marchands, efface la classe chez les autres", async () => {
    const store = await PgCharacterStore.connect(url!);
    const pool = new pg.Pool({ connectionString: url! });
    try {
      const smith = await store.create("Forgeron", newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "guardian"));
      const other = await store.create("Gardien", newCharacterData("jarnvidr", { x: 3.5, y: 2.5 }, "guardian"));
      await pool.query(`UPDATE characters SET role = 'merchant', build = 'smith' WHERE id = $1`, [smith.record.id]);
      await pool.query(
        `UPDATE characters SET jobs = jobs || '{"alchemist": {"level": 3, "xp": 0}}'::jsonb,
           presets = presets || '{"alchemist": {"equipment": {}}}'::jsonb WHERE id = $1`,
        [other.record.id],
      );
      await pool.query(MIGRATIONS.find((m) => m.version === 9)!.sql);
      const left = await pool.query<{ id: string; jobs: Record<string, unknown>; presets: Record<string, unknown> }>(
        "SELECT id, jobs, presets FROM characters WHERE id = ANY($1)",
        [[smith.record.id, other.record.id]],
      );
      assert.deepEqual(left.rows.map((r) => String(r.id)), [String(other.record.id)], "le forgeron est supprimé");
      assert.equal(left.rows[0]!.jobs.alchemist, undefined);
      assert.equal(left.rows[0]!.presets.alchemist, undefined);
      assert.equal((await pool.query("SELECT 1 FROM items WHERE character_id = $1", [smith.record.id])).rowCount, 0);
    } finally {
      await pool.end();
      await store.close();
    }
  });

  it("comptes : identité, session, personnage unique, jeton de jeu, déconnexion", async () => {
    const store = await PgCharacterStore.connect(url!);
    try {
      const subject = `test-${Date.now()}-${Math.random()}`;
      const accountId = await store.accountForIdentity({ provider: "google", subject, email: null });
      assert.equal(await store.accountForIdentity({ provider: "google", subject, email: "a@exemple.fr" }), accountId);
      const other = await store.accountForIdentity({ provider: "google", subject: `${subject}-autre`, email: null });
      assert.notEqual(other, accountId);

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

      await store.deleteSession(session);
      assert.equal(await store.findByToken(replaced), null, "jetons de jeu morts avec la session");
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
