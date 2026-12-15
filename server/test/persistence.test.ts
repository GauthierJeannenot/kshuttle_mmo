/**
 * Test du stockage PostgreSQL. Exige une base : il est sauté si TEST_DATABASE_URL n'est pas défini.
 * Exemple : TEST_DATABASE_URL=postgres://mmo:mmo@localhost:5432/mmo npm test
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PgCharacterStore } from "../src/persistence.ts";

const url = process.env.TEST_DATABASE_URL;

describe("stockage PostgreSQL", { skip: url ? false : "TEST_DATABASE_URL non défini" }, () => {
  it("crée, retrouve par jeton et sauvegarde un personnage", async () => {
    const store = await PgCharacterStore.connect(url!);
    try {
      const { record, token } = await store.create("Testeur", { zone: "test", pos: { x: 3.5, y: 2.5 }, hp: 100 });
      const found = await store.findByToken(token);
      assert.deepEqual(found, record);
      await store.save(record.id, { zone: "test", pos: { x: 7.25, y: 4.5 }, hp: 42 });
      const updated = await store.findByToken(token);
      assert.deepEqual(updated, { ...record, pos: { x: 7.25, y: 4.5 }, hp: 42 });
      assert.equal(await store.findByToken("jeton-inconnu"), null);
    } finally {
      await store.close();
    }
  });
});
