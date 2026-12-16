import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addItems, addXp, computeStats, createItem, equip, newCharacterData, raiseAttribute, unequip, unspent } from "../src/character.ts";
import { config } from "../src/config.ts";
import { MAX_LEVEL, xpFactor, xpToNext } from "../src/content/progression.ts";
import { attributePointsAt, type Build } from "../../shared/protocol.ts";

const fresh = (build: Build = "hunter") => newCharacterData("z", { x: 1.5, y: 1.5 }, build);

/** Aléa fixe : renvoie les valeurs données en boucle. */
function seq(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length]!;
}

describe("progression", () => {
  it("nouveau personnage : niveau 1, attributs à 1, 48 points, PV pleins", () => {
    const c = fresh("bulwark");
    assert.equal(c.level, 1);
    assert.deepEqual(c.attributes, { str: 1, agi: 1, vit: 1, int: 1, dex: 1, luk: 1 });
    assert.equal(unspent(c), 48);
    assert.equal(c.hp, computeStats(c).derived.maxHp);
  });

  it("PV du métier : les gardiens (Croisé, Chevalier) ont le plus de PV, le Runiste (Sorcier) le moins", () => {
    const hp = (b: Build) => {
      const c = fresh(b);
      addXp(c, 1e9);
      return computeStats(c).derived.maxHp;
    };
    assert.ok(hp("thunder") > hp("bulwark") && hp("bulwark") > hp("hunter"));
    assert.ok(hp("hunter") > hp("volva") && hp("volva") > hp("runecaster"));
  });

  it("courbe d'XP de Ragnarok : 9 XP au niveau 1, croissante, nulle au niveau maximum", () => {
    assert.equal(MAX_LEVEL, 99);
    assert.equal(xpToNext(1), 9);
    assert.equal(xpToNext(98), 99_999_998);
    for (let l = 1; l < MAX_LEVEL - 1; l++) assert.ok(xpToNext(l + 1) > xpToNext(l));
    assert.equal(xpToNext(MAX_LEVEL), 0);
  });

  it("XP : passage de plusieurs niveaux d'un coup, points gagnés, reste conservé", () => {
    const c = fresh();
    const levels = addXp(c, xpToNext(1) + xpToNext(2) + 5);
    assert.deepEqual(levels, [2, 3]);
    assert.equal(c.level, 3);
    assert.equal(c.xp, 5);
    assert.equal(unspent(c), attributePointsAt(3));
    assert.equal(attributePointsAt(3), 54);
  });

  it("XP plafonnée au niveau maximum", () => {
    const c = fresh();
    addXp(c, 2e9);
    assert.equal(c.level, MAX_LEVEL);
    assert.equal(c.xp, 0);
    assert.deepEqual(addXp(c, 100), []);
  });

  it("facteur d'XP selon l'écart de niveau", () => {
    assert.equal(xpFactor(5, 5), 1);
    assert.equal(xpFactor(7, 5), 1);
    assert.ok(xpFactor(9, 5) < 1);
    assert.equal(xpFactor(30, 2), 0.1);
    assert.ok(xpFactor(3, 5) > 1 && xpFactor(1, 20) === 1.5);
  });

  it("monter un attribut : coût croissant, refus si insuffisant ou au-delà de 99", () => {
    const c = fresh();
    const before = computeStats(c);
    assert.equal(raiseAttribute(c, "str", 9), "ok"); // 1 → 10 : 9 × 2
    assert.equal(unspent(c), 48 - 18);
    assert.equal(raiseAttribute(c, "str", 1), "ok"); // 10 → 11 : 2
    assert.equal(raiseAttribute(c, "str", 1), "ok"); // 11 → 12 : 3
    assert.equal(unspent(c), 48 - 23);
    assert.ok(computeStats(c).derived.atk > before.derived.atk);
    assert.equal(raiseAttribute(c, "agi", 20), "not_enough_points");
    assert.equal(raiseAttribute(c, "agi", 0), "not_enough_points");
    assert.equal(raiseAttribute(c, "agi", 99), "attribute_max");
    assert.equal(c.attributes.agi, 1, "refus : rien n'a changé");
  });
});

describe("objets et équipement", () => {
  it("équipement commun : base fixe + un bonus ; peu commun : deux bonus plus gros", () => {
    const common = createItem("ash_blade", { rarity: "common", rng: seq(0, 0.99) });
    // bonusPool ["atk", "matk"] : rng 0 -> ATK d'arme ; rng 0.99 -> valeur max (2) × tier 1 × 3 (ATK d'arme).
    assert.deepEqual(common.stats, { atk: 15 + 6 });
    assert.equal(common.kind, "equipment");
    assert.equal(common.slot, "weapon");
    const uncommon = createItem("ash_blade", { rarity: "uncommon", rng: seq(0.99, 0, 0.99, 0.99) });
    // Deux tirages : MATK +2, puis MATK +4.
    assert.deepEqual(uncommon.stats, { atk: 15, matk: 6 });
    assert.equal(uncommon.rarity, "uncommon");
    assert.notEqual(common.uid, uncommon.uid);
  });

  it("composants et âmes s'empilent, l'équipement non", () => {
    const c = fresh();
    addItems(c, [createItem("glowmoss_tuft", { quantity: 2 })]);
    const { received: got, lost } = addItems(c, [createItem("glowmoss_tuft", { quantity: 3 }), createItem("moss_hood"), createItem("moss_hood")]);
    assert.deepEqual(lost, []);
    assert.equal(c.inventory.length, 3);
    assert.equal(c.inventory[0]!.quantity, 5);
    assert.equal(got[0]!.uid, c.inventory[0]!.uid, "le butin empilé porte l'uid de la pile");
    assert.equal(got[0]!.quantity, 3, "et la quantité reçue");
  });

  it("inventaire plein : l'objet non empilable est perdu, la pile existante grossit", () => {
    const c = fresh();
    addItems(c, [createItem("glowmoss_tuft")]);
    for (let i = 1; i < config.player.inventorySlots; i++) c.inventory.push(createItem("moss_hood"));
    const hood = createItem("moss_hood");
    assert.deepEqual(addItems(c, [hood]), { received: [], lost: [hood] });
    assert.deepEqual(addItems(c, [createItem("glowmoss_tuft")]).received.length, 1);
    assert.equal(c.inventory[0]!.quantity, 2);
  });

  it("équiper modifie les stats ; l'objet remplacé revient dans l'inventaire ; déséquiper le range", () => {
    const c = fresh();
    const base = computeStats(c);
    const a = createItem("ash_blade", { rarity: "common", rng: seq(0, 0) });
    const b = createItem("ironwood_spear", { rarity: "common", rng: seq(0, 0) });
    addItems(c, [a, b]);
    assert.equal(equip(c, a.uid), "ok");
    assert.equal(computeStats(c).derived.weaponAtk, base.derived.weaponAtk + a.stats!.atk!);
    assert.equal(c.inventory.length, 1);
    assert.equal(equip(c, b.uid), "ok");
    assert.equal(c.equipment.weapon!.uid, b.uid);
    assert.deepEqual(c.inventory.map((i) => i.uid), [a.uid]);
    assert.equal(unequip(c, "weapon"), "ok");
    assert.deepEqual(computeStats(c), base);
    assert.equal(c.inventory.length, 2);
  });

  it("refuse d'équiper un objet absent ou qui n'est pas de l'équipement, ou de vider un emplacement vide", () => {
    const c = fresh();
    const mat = createItem("iron_fang");
    addItems(c, [mat]);
    assert.equal(equip(c, mat.uid), "invalid_item");
    assert.equal(equip(c, "inconnu"), "invalid_item");
    assert.equal(unequip(c, "head"), "invalid_item");
  });

  it("déséquiper avec un inventaire plein : inventory_full", () => {
    const c = fresh();
    const hood = createItem("moss_hood");
    addItems(c, [hood]);
    assert.equal(equip(c, hood.uid), "ok");
    for (let i = 0; i < config.player.inventorySlots; i++) c.inventory.push(createItem("moss_hood"));
    assert.equal(unequip(c, "head"), "inventory_full");
    assert.equal(c.equipment.head!.uid, hood.uid);
  });
});
