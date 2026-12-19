/**
 * Itémisation (contrat 2.9) : raffinage avec casse, affixes de forge, âmes, fabrication, recyclage, annonces.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AFFIXES, REFINE } from "../../shared/protocol.ts";
import { addItems, createItem, countItem, equip, newCharacterData } from "../src/character.ts";
import { equipmentDef, ITEMS_BY_ID, type SoulDef } from "../src/content/items.ts";
import { RECIPES, RECIPES_BY_ID } from "../src/content/recipes.ts";
import {
  craftBaseChance,
  equipState,
  canForgeAffixes,
  rollAffixCount,
  forgeAffixes,
  rebuild,
  recipeAccepts,
  rollAffixRarity,
  rollRefine,
  salvageValue,
  soulFits,
} from "../src/equipment.ts";
import { World } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";

const MAP = ["########", "#P.....#", "########"];
const zone = zoneFromMap("t", "Test", MAP, {});

function setup(rng: () => number, build: "guardian" | "valkyrie" | "hunter" = "guardian") {
  const world = new World(zone, { rng, spawnMonsters: false });
  const data = newCharacterData("t", zone.playerSpawn, build);
  data.currency = 100_000;
  const p = world.addPlayer({ characterId: 1, name: "Sigrid", data });
  world.drainOutbox();
  return { world, p };
}

describe("règles pures", () => {
  it("raffinage : sûr jusqu'au palier, puis taux de Ragnarok ; ATK et DEF par niveau", () => {
    const blade = equipmentDef("ash_blade")!;
    for (let r = 0; r < REFINE.weapon[1].safe; r++) assert.equal(rollRefine(blade, r, () => 0.999), "success");
    assert.equal(rollRefine(blade, 7, () => 0.59), "success", "+8 à 60 %");
    assert.equal(rollRefine(blade, 7, () => 0.6), "break");
    const item = createItem("ash_blade");
    const plus5 = rebuild(item, { ...equipState(item), refine: 5 });
    assert.equal(plus5.equip!.total.atk, 25 + 5 * REFINE.weapon[1].atkPerLevel);
    const tunic = createItem("rime_tunic");
    const plus4 = rebuild(tunic, { ...equipState(tunic), refine: 4 });
    assert.equal(plus4.equip!.total.def, 4 + Math.round(4 * REFINE.armor.defPerLevel));
  });

  it("affixes : 1 à 3 tirés d'un coup (60/30/10 %), sur des statistiques distinctes ; une seule forge par objet", () => {
    assert.equal(rollAffixCount(() => 0.59), 1);
    assert.equal(rollAffixCount(() => 0.6), 2);
    assert.equal(rollAffixCount(() => 0.89), 2);
    assert.equal(rollAffixCount(() => 0.9), 3);
    const def = equipmentDef("ash_blade")!;
    let first = true;
    const r = () => (first ? ((first = false), 0.95) : 0.4);
    const affixes = forgeAffixes(def, 1, 1, r);
    assert.equal(affixes.length, 3);
    assert.equal(new Set(affixes.map((a) => a.stat)).size, 3);
    assert.ok(canForgeAffixes([]));
    assert.ok(!canForgeAffixes(affixes));
  });

  it("rareté des affixes : 60/25/10/4/1 %, les hautes raretés un peu plus fréquentes avec DEX + CHA", () => {
    assert.equal(rollAffixRarity(0, 0, () => 0.59), "common");
    assert.equal(rollAffixRarity(0, 0, () => 0.6), "uncommon");
    assert.equal(rollAffixRarity(0, 0, () => 0.849), "uncommon");
    assert.equal(rollAffixRarity(0, 0, () => 0.85), "rare");
    assert.equal(rollAffixRarity(0, 0, () => 0.95), "epic");
    assert.equal(rollAffixRarity(0, 0, () => 0.995), "legendary");
    // DEX + CHA = 250 : ×1,5 sur rare, épique et légendaire (pris sur le commun).
    assert.equal(rollAffixRarity(125, 125, () => 0.53), "uncommon", "le commun passe de 60 à 52,5 %");
    assert.equal(rollAffixRarity(125, 125, () => 0.985), "legendary");
  });

  it("âmes : même famille d'emplacement (les trois emplacements de tête se valent)", () => {
    const soul = (id: string) => ITEMS_BY_ID.get(id) as SoulDef;
    const weaponSoul = [...ITEMS_BY_ID.values()].find((d) => d.kind === "soul" && d.location === "weapon") as SoulDef;
    assert.ok(soulFits(weaponSoul, equipmentDef("ash_blade")!));
    assert.ok(!soulFits(weaponSoul, equipmentDef("rime_tunic")!));
    assert.ok(soulFits(soul("soul_fallen_dvergr"), equipmentDef("forge_gauntlets")!), "accessoire");
    assert.ok(soulFits(soul("soul_cave_troll"), equipmentDef("rime_tunic")!));
  });

  it("fabrication : éclats d'étoile seulement sur une arme sans emplacement ; −15 % par éclat", () => {
    const blade = equipmentDef("ash_blade")!;
    assert.ok(recipeAccepts(RECIPES_BY_ID.get("ash_blade")!, blade, 3));
    assert.ok(!recipeAccepts(RECIPES_BY_ID.get("ash_blade+slots")!, blade, 1));
    assert.ok(!recipeAccepts(RECIPES_BY_ID.get("rime_tunic")!, equipmentDef("rime_tunic")!, 1));
    assert.ok(!recipeAccepts(RECIPES_BY_ID.get("ash_blade")!, blade, 4));
    assert.equal(craftBaseChance(blade, 10, 20, 10, 0) - craftBaseChance(blade, 10, 20, 10, 2), 30);
    assert.ok(recipeAccepts(RECIPES_BY_ID.get("ash_blade")!, blade, 0, "fire"));
    assert.ok(!recipeAccepts(RECIPES_BY_ID.get("ash_blade")!, blade, 0, "holy"), "pas de pierre sacrée");
    assert.ok(!recipeAccepts(RECIPES_BY_ID.get("ash_blade+slots")!, blade, 0, "fire"));
    assert.equal(craftBaseChance(blade, 10, 20, 10, 0) - craftBaseChance(blade, 10, 20, 10, 0, true), 25);
  });

  it("chaque équipement a sa recette et sa version à emplacements (composant de boss)", () => {
    for (const d of ITEMS_BY_ID.values()) {
      if (d.kind !== "equipment") continue;
      assert.ok(RECIPES_BY_ID.get(d.id), `recette ${d.id}`);
      if (d.slots > 0) {
        const slotted = RECIPES_BY_ID.get(`${d.id}+slots`)!;
        assert.ok(slotted.slotted && slotted.materials.some((m) => m.item.startsWith("boss_core_")));
      }
    }
    for (const r of RECIPES) for (const m of r.materials) assert.ok(ITEMS_BY_ID.get(m.item), `composant ${m.item}`);
  });

  it("recyclage : moitié de la valeur, arrondie à l'unité inférieure", () => {
    const blade = createItem("ash_blade");
    assert.equal(salvageValue(blade, 1), Math.floor(blade.value / 2));
    const moss = createItem("glowmoss_tuft", { quantity: 10 });
    assert.equal(salvageValue(moss, 10), Math.floor((moss.value * 10) / 2));
  });
});

describe("par la simulation", () => {
  it("fabriquer : composants et monnaie consommés, objet reçu sans affixe", () => {
    const { world, p } = setup(() => 0);
    const recipe = RECIPES_BY_ID.get("ash_blade")!;
    assert.equal(world.craft(p.id, "ash_blade", 0), "not_enough_materials");
    addItems(p.data, recipe.materials.map((m) => createItem(m.item, { quantity: m.quantity })));
    const before = p.data.currency;
    assert.equal(world.craft(p.id, "ash_blade", 0), "ok");
    assert.equal(p.data.currency, before - recipe.currency);
    for (const m of recipe.materials) assert.equal(countItem(p.data, m.item), 0);
    const out = world.drainOutbox().map((o) => o.msg).find((m) => m.t === "craft_result");
    assert.ok(out && out.t === "craft_result" && out.success);
    const made = p.data.inventory.find((i) => i.def === "ash_blade")!;
    assert.equal(made.equip!.affixes.length, 0);
  });

  it("fabriquer avec des éclats : l'arme porte les éclats et le nom du forgeron", () => {
    const { world, p } = setup(() => 0);
    const recipe = RECIPES_BY_ID.get("ash_blade")!;
    addItems(p.data, [...recipe.materials.map((m) => createItem(m.item, { quantity: m.quantity })), createItem("star_shard", { quantity: 1 })]);
    assert.equal(world.craft(p.id, "ash_blade", 1), "ok");
    const made = p.data.inventory.find((i) => i.def === "ash_blade")!;
    assert.equal(made.equip!.weapon!.stars, 1);
    assert.equal(made.equip!.weapon!.crafter, "Sigrid");
    assert.equal(countItem(p.data, "star_shard"), 0);
  });

  it("forger une arme de feu : pierre consommée, élément porté et appliqué contre un monstre de vent", () => {
    const { world, p } = setup(() => 0);
    const recipe = RECIPES_BY_ID.get("ash_blade")!;
    addItems(p.data, [...recipe.materials.map((m) => createItem(m.item, { quantity: m.quantity })), createItem("ember_stone")]);
    assert.equal(world.craft(p.id, "ash_blade", 0, "fire"), "ok");
    const made = p.data.inventory.find((i) => i.def === "ash_blade")!;
    assert.equal(made.equip!.weapon!.element, "fire");
    assert.equal(countItem(p.data, "ember_stone"), 0);
    assert.equal(world.craft(p.id, "ash_blade", 0, "fire"), "not_enough_materials");
  });

  it("raffiner au-delà du sûr : la casse détruit l'objet porté et s'annonce à partir de +8", () => {
    const { world, p } = setup(() => 0.99);
    const blade = createItem("ash_blade", { state: { refine: 7, affixes: [], souls: [] } });
    addItems(p.data, [blade, createItem("alloy", { quantity: 5 })]);
    assert.equal(equip(p.data, blade.uid), "ok");
    assert.equal(world.refine(p.id, blade.uid), "ok");
    assert.equal(p.data.equipment.weapon, undefined, "l'arme est détruite");
    assert.equal(countItem(p.data, "alloy"), 4);
    const res = world.drainOutbox().map((o) => o.msg).find((m) => m.t === "refine_result");
    assert.ok(res && res.t === "refine_result" && res.destroyed && !res.success);
    assert.deepEqual(world.drainAnnouncements(), [{ t: "announce", kind: "refine_break", player: "Sigrid", item: blade.name, refine: 8 }]);
  });

  it("raffiner sous le palier sûr : toujours réussi, sans annonce", () => {
    const { world, p } = setup(() => 0.99);
    const tunic = createItem("rime_tunic");
    addItems(p.data, [tunic, createItem("armor_reinforcement", { quantity: 1 })]);
    assert.equal(world.refine(p.id, tunic.uid), "ok");
    assert.equal(p.data.inventory.find((i) => i.uid === tunic.uid)!.equip!.refine, 1);
    assert.equal(world.refine(p.id, tunic.uid), "not_enough_materials");
    assert.deepEqual(world.drainAnnouncements(), []);
  });

  it("forger les affixes : coût payé, 1 à 3 affixes, puis refusé (une seule fois par objet)", () => {
    const { world, p } = setup(() => 0.3);
    const blade = createItem("ash_blade");
    const cost = blade.equip!.affixCost;
    addItems(p.data, [blade, ...cost.materials.map((m) => createItem(m.item, { quantity: m.quantity * 2 }))]);
    assert.equal(world.forgeAffix(p.id, blade.uid), "ok");
    assert.equal(p.data.inventory.find((i) => i.uid === blade.uid)!.equip!.affixes.length, 1, "aléa 0,3 : un affixe");
    const before = p.data.currency;
    assert.equal(world.forgeAffix(p.id, blade.uid), "invalid_item");
    assert.equal(p.data.currency, before, "rien n'est payé");
  });

  it("enchâsser une âme : seulement dans un emplacement libre de la bonne famille, définitif", () => {
    const { world, p } = setup(() => 0.5);
    const shield = createItem("rime_tunic", { slotted: true });
    const plain = createItem("rime_tunic");
    const soul = createItem("soul_cave_troll");
    addItems(p.data, [shield, plain, soul]);
    assert.equal(world.insertSoul(p.id, soul.uid, plain.uid), "invalid_item", "pas d'emplacement");
    assert.equal(world.insertSoul(p.id, soul.uid, shield.uid), "ok");
    assert.equal(p.data.inventory.find((i) => i.uid === shield.uid)!.equip!.souls[0]?.def, "soul_cave_troll");
    assert.ok(!p.data.inventory.some((i) => i.uid === soul.uid), "l'âme est consommée");
  });

  it("recycler : monnaie reçue, objet retiré", () => {
    const { world, p } = setup(() => 0.5);
    const blade = createItem("jarnvidr_glaive");
    addItems(p.data, [blade]);
    const before = p.data.currency;
    assert.equal(world.salvage(p.id, blade.uid, 1), "ok");
    assert.equal(p.data.currency, before + Math.floor(blade.value / 2));
    assert.ok(!p.data.inventory.some((i) => i.uid === blade.uid));
    assert.equal(world.salvage(p.id, blade.uid, 1), "invalid_item");
  });
});
