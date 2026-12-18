import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addItems, addXp, computeStats, createItem, equip, newCharacterData, raiseAttribute, STARTER_POTION, STARTER_POTION_COUNT, STARTER_WEAPON, starterCharacterData, unequip, unspent } from "../src/character.ts";
import { ITEMS_BY_ID } from "../src/content/items.ts";
import { config } from "../src/config.ts";
import { BASE_XP_RATE, MAX_LEVEL, xpFactor, xpToNext } from "../src/content/progression.ts";
import { attributePointsAt, type Build } from "../../shared/protocol.ts";

const fresh = (build: Build = "hunter") => newCharacterData("z", { x: 1.5, y: 1.5 }, build);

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

  it("courbe d'XP de Ragnarok au taux du serveur (×0,2 : table ×5) : 45 XP au niveau 1, croissante, nulle au niveau maximum", () => {
    assert.equal(MAX_LEVEL, 99);
    assert.equal(BASE_XP_RATE, 0.2);
    assert.equal(xpToNext(1), 45);
    assert.equal(xpToNext(98), 499_999_990);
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
    addXp(c, 3e9);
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
  it("équipement de départ : arme de la classe portée (niveau 1) et potions basiques", () => {
    for (const job of Object.keys(STARTER_WEAPON) as Array<keyof typeof STARTER_WEAPON>) {
      const c = starterCharacterData("z", { x: 1.5, y: 1.5 }, job);
      assert.equal(c.equipment.weapon?.def, STARTER_WEAPON[job]);
      assert.equal(ITEMS_BY_ID.get(STARTER_WEAPON[job])?.minLevel, 1, `${job} : arme au niveau requis 1`);
      const potions = c.inventory.filter((i) => i.def === STARTER_POTION);
      assert.equal(potions.length, 1);
      assert.equal(potions[0]!.quantity, STARTER_POTION_COUNT);
      assert.equal(ITEMS_BY_ID.get(STARTER_POTION)?.minLevel, 1, "potion utilisable au niveau 1");
      assert.equal(c.hp, computeStats(c).derived.maxHp);
    }
  });

  it("objets fixes : bonus de la définition, sans affixe ni emplacement d'âme à la création", () => {
    const blade = createItem("ash_blade");
    assert.equal(blade.kind, "equipment");
    assert.deepEqual(blade.equip!.locations, ["weapon"]);
    assert.deepEqual(blade.equip!.weapon, { type: "sword_1h", level: 1, atk: 25 });
    assert.deepEqual(blade.equip!.total, { atk: 25 });
    assert.deepEqual(blade.equip!.affixes, []);
    assert.deepEqual(blade.equip!.souls, []);
    assert.equal(blade.rarity, "common");
    const slotted = createItem("ash_blade", { slotted: true });
    assert.ok(slotted.equip!.souls.length > 0, "version à emplacements d'âme");
    assert.equal(slotted.value, 2 * blade.value, "valeur doublée");
    assert.notEqual(blade.uid, slotted.uid);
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
    const c = fresh("valkyrie");
    c.equipment.weapon = undefined;
    const base = computeStats(c);
    const a = createItem("ash_blade");
    const b = createItem("ironwood_spear");
    addItems(c, [a, b]);
    assert.equal(equip(c, a.uid), "ok");
    assert.equal(computeStats(c).derived.weaponAtk, base.derived.weaponAtk + 25);
    assert.equal(c.inventory.length, 1);
    assert.equal(equip(c, b.uid), "ok");
    assert.equal(c.equipment.weapon!.uid, b.uid);
    assert.deepEqual(c.inventory.map((i) => i.uid), [a.uid]);
    assert.equal(unequip(c, "weapon"), "ok");
    assert.deepEqual(computeStats(c), base);
    assert.equal(c.inventory.length, 2);
  });

  it("arme à deux mains : retire le bouclier ; bouclier refusé avec une arme à deux mains", () => {
    const c = fresh("thunder");
    addXp(c, 1e5);
    assert.ok(c.level >= 14);
    const mace = createItem("oak_cudgel");
    const targe = createItem("barrow_targe");
    const axe = createItem("boarding_axe");
    addItems(c, [mace, targe, axe]);
    assert.equal(equip(c, mace.uid), "ok");
    assert.equal(equip(c, targe.uid), "ok");
    assert.equal(equip(c, axe.uid), "ok");
    assert.equal(c.equipment.weapon!.uid, axe.uid);
    assert.equal(c.equipment.shield, undefined, "le bouclier est retiré");
    assert.deepEqual(c.inventory.map((i) => i.uid).sort(), [mace.uid, targe.uid].sort());
    assert.equal(equip(c, targe.uid), "invalid_item", "pas de bouclier avec une hache à deux mains");
  });

  it("niveau requis : not_unlocked", () => {
    const c = fresh("valkyrie");
    const sword = createItem("black_iron_blade");
    addItems(c, [sword]);
    assert.equal(equip(c, sword.uid), "not_unlocked");
  });

  it("refuse d'équiper un objet absent ou qui n'est pas de l'équipement, ou de vider un emplacement vide", () => {
    const c = fresh();
    const mat = createItem("iron_fang");
    addItems(c, [mat]);
    assert.equal(equip(c, mat.uid), "invalid_item");
    assert.equal(equip(c, "inconnu"), "invalid_item");
    assert.equal(unequip(c, "head_top"), "invalid_item");
  });

  it("déséquiper avec un inventaire plein : inventory_full", () => {
    const c = fresh();
    const hood = createItem("moss_hood");
    addItems(c, [hood]);
    assert.equal(equip(c, hood.uid), "ok");
    for (let i = 0; i < config.player.inventorySlots; i++) c.inventory.push(createItem("moss_hood"));
    assert.equal(unequip(c, "head_top"), "inventory_full");
    assert.equal(c.equipment.head_top!.uid, hood.uid);
  });
});
