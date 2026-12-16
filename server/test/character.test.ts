import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addItems,
  addXp,
  assignPoints,
  computeStats,
  createItem,
  equip,
  newCharacterData,
  unequip,
} from "../src/character.ts";
import { config } from "../src/config.ts";
import { BUILD_GROWTH, buildStats, MAX_LEVEL, POINTS_PER_LEVEL, ROLE_BUILDS, STAT_PER_POINT, xpFactor, xpToNext } from "../src/content/progression.ts";
import type { Build } from "../../shared/protocol.ts";

const fresh = (build: Build = "hunter") => newCharacterData("z", { x: 1.5, y: 1.5 }, build);

/** Aléa fixe : renvoie les valeurs données en boucle. */
function seq(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length]!;
}

describe("progression", () => {
  it("nouveau personnage : niveau 1, PV pleins, stats du build", () => {
    const c = fresh("bulwark");
    assert.equal(c.level, 1);
    assert.deepEqual(computeStats(c), buildStats("bulwark", 1));
    assert.equal(c.hp, buildStats("bulwark", 1).maxHp);
  });

  it("les builds diffèrent : gardiens plus de PV et de défense, Chasseur plus d'attaque, Runiste plus de puissance, Völva plus de soin", () => {
    for (const level of [1, 10, 30]) {
      const st = Object.fromEntries(Object.keys(BUILD_GROWTH).map((b) => [b, buildStats(b as Build, level)])) as Record<Build, ReturnType<typeof buildStats>>;
      const others = (keep: Build[]) => (Object.keys(st) as Build[]).filter((b) => !keep.includes(b)).map((b) => st[b]);
      for (const g of ROLE_BUILDS.guardian) {
        for (const o of others([...ROLE_BUILDS.guardian])) {
          assert.ok(st[g].maxHp > o.maxHp, `${g} PV`);
          assert.ok(st[g].defense >= o.defense, `${g} défense`);
        }
      }
      for (const o of others(["hunter"])) assert.ok(st.hunter.attack > o.attack, "Chasseur attaque");
      for (const o of others(["runecaster"])) assert.ok(st.runecaster.power > o.power, "Runiste puissance");
      for (const o of others(["volva"])) assert.ok(st.volva.heal > o.heal, "Völva soin");
    }
  });

  it("courbe d'XP croissante, nulle au niveau maximum", () => {
    for (let l = 1; l < MAX_LEVEL; l++) assert.ok(xpToNext(l + 1) > xpToNext(l) || l + 1 === MAX_LEVEL);
    assert.equal(xpToNext(MAX_LEVEL), 0);
  });

  it("XP : passage de plusieurs niveaux d'un coup, points gagnés, reste conservé", () => {
    const c = fresh();
    const levels = addXp(c, xpToNext(1) + xpToNext(2) + 5);
    assert.deepEqual(levels, [2, 3]);
    assert.equal(c.level, 3);
    assert.equal(c.xp, 5);
    assert.equal(c.unspentPoints, 2 * POINTS_PER_LEVEL);
  });

  it("XP plafonnée au niveau maximum", () => {
    const c = fresh();
    addXp(c, 1e9);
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

  it("points d'attributs : répartis, statistiques dérivées, refus si insuffisants", () => {
    const c = fresh();
    addXp(c, xpToNext(1));
    const before = computeStats(c);
    assert.equal(assignPoints(c, "attack", 2), "ok");
    assert.equal(assignPoints(c, "maxHp", 1), "ok");
    const after = computeStats(c);
    assert.equal(after.attack, before.attack + 2 * STAT_PER_POINT.attack);
    assert.equal(after.maxHp, before.maxHp + STAT_PER_POINT.maxHp);
    assert.equal(c.unspentPoints, 0);
    assert.equal(assignPoints(c, "defense", 1), "not_enough_points");
    assert.equal(assignPoints(c, "defense", 0), "not_enough_points");
  });
});

describe("objets et équipement", () => {
  it("équipement commun : base fixe + un bonus ; peu commun : deux bonus plus gros", () => {
    const common = createItem("ash_blade", { rarity: "common", rng: seq(0, 0.99) });
    // bonusPool ["attack", "power"] : rng 0 -> attack ; rng 0.99 -> valeur max (2) × tier 1.
    assert.deepEqual(common.stats, { attack: 5 + 2 });
    assert.equal(common.kind, "equipment");
    assert.equal(common.slot, "weapon");
    const uncommon = createItem("ash_blade", { rarity: "uncommon", rng: seq(0.99, 0, 0.99, 0.99) });
    // Deux tirages : power +2, puis power +4.
    assert.deepEqual(uncommon.stats, { attack: 5, power: 6 });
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
    assert.equal(computeStats(c).attack, base.attack + a.stats!.attack!);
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
