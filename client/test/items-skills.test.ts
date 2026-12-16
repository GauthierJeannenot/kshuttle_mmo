import { describe, expect, it } from "vitest";
import {
  buildCanWear,
  candidatesFor,
  craftChance,
  displacedBy,
  displayName,
  equipmentSlots,
  fittingSouls,
  formatStats,
  gainedItems,
  isEquippable,
  missingMaterials,
  nextRefine,
  recipesForBuild,
  sortInventory,
  soulFits,
  statDelta,
  targetSlots,
} from "../src/game/inventory";
import { barSkills, cooldownRemaining, formatCooldown, skillBar } from "../src/game/skills";
import { gear, item, SKILLS } from "./helpers";

describe("inventaire", () => {
  const sword = gear("s1", ["weapon"], { atk: 18, matk: 1 }, { weapon: { type: "sword_1h", level: 1, atk: 18 }, builds: ["bulwark"] }, { name: "Épée", rarity: "rare" });
  const axe = gear("s2", ["weapon"], { atk: 12, def: 1 }, { weapon: { type: "axe_2h", level: 1, atk: 12 }, builds: ["thunder"] }, { name: "Hache" });
  const shield = gear("sh", ["shield"], { def: 3 }, {}, { name: "Bouclier" });
  const mask = gear("mk", ["head_mid", "head_low"], { int: 1 }, {}, { name: "Masque" });
  const ring = gear("r1", ["accessory"], { dex: 1 }, {}, { name: "Anneau" });
  const potion = item("p", { name: "Potion", kind: "consumable", quantity: 3 });
  const soul = item("a", { name: "Âme", kind: "soul", rarity: "legendary", soul: { location: "weapon", description: "Arme : ATK +5." } });
  const bark = item("b", { name: "Écorce", kind: "material" });

  it("tri : équipement, consommables, matériaux, âmes ; rareté décroissante", () => {
    expect(sortInventory([soul, bark, axe, potion, sword]).map((i) => i.uid)).toEqual(["s1", "s2", "p", "b", "a"]);
  });

  it("équipable seulement avec des emplacements ; port réservé par build et type d'arme", () => {
    expect(isEquippable(sword)).toBe(true);
    expect(isEquippable(potion)).toBe(false);
    expect(isEquippable(item("x", { kind: "equipment" }))).toBe(false);
    expect(buildCanWear(sword, "bulwark")).toBe(true);
    expect(buildCanWear(sword, "hunter")).toBe(false);
  });

  it("comparaison avec ce que l'objet remplacerait (bouclier compris pour une arme à deux mains)", () => {
    expect(statDelta(sword, [axe])).toEqual({ atk: 6, def: -1, matk: 1 });
    expect(statDelta(sword, [])).toEqual({ atk: 18, matk: 1 });
    expect(formatStats(statDelta(sword, [axe]))).toBe("ATK +6, MATK +1, DEF −1 %");
    expect(displacedBy(axe, { weapon: sword, shield }).map((i) => i.uid)).toEqual(["s1", "sh"]);
    expect(displacedBy(mask, { head_mid: mask }).map((i) => i.uid)).toEqual([]);
    // Attributs d'abord ; critique en dixièmes de % ; incantation affichée comme une réduction.
    expect(formatStats({ crit: 30, luk: 2, castPct: 10, maxHpPct: 5 })).toBe("CHA +2, PV max +5 %, Critique +3 %, Incantation −10 %");
  });

  it("dix emplacements dans l'ordre de Ragnarok ; accessoire dans le premier emplacement libre", () => {
    const slots = equipmentSlots({ weapon: sword });
    expect(slots.map((s) => s.slot)).toEqual(["head_top", "head_mid", "head_low", "armor", "weapon", "shield", "garment", "shoes", "accessory_1", "accessory_2"]);
    expect(slots[4]!.item?.uid).toBe("s1");
    expect(candidatesFor([potion, axe, sword], "weapon").map((i) => i.uid)).toEqual(["s1", "s2"]);
    expect(candidatesFor([ring], "accessory_2").map((i) => i.uid)).toEqual(["r1"]);
    expect(targetSlots(ring, { accessory_1: ring })).toEqual(["accessory_2"]);
    expect(targetSlots(mask, {})).toEqual(["head_mid", "head_low"]);
  });

  it("nom affiché : raffinage et emplacements d'âme ; raffinage suivant", () => {
    const plus7 = gear("w", ["weapon"], { atk: 39 }, { refine: 7, souls: [null, null], weapon: { type: "sword_1h", level: 1, atk: 25 } }, { name: "Lame" });
    expect(displayName(plus7)).toBe("+7 Lame [2]");
    expect(nextRefine(plus7)).toEqual({ chance: 60, safe: false, material: "alloy", currency: 3, target: 8 });
    expect(nextRefine(shield)).toEqual({ chance: 100, safe: true, material: "armor_reinforcement", currency: 100, target: 1 });
    expect(nextRefine(gear("z", ["armor"], {}, { refine: 10 }))).toBeNull();
  });

  it("âmes : même famille d'emplacement, un emplacement libre", () => {
    const slotted = gear("w2", ["weapon"], { atk: 25 }, { souls: [null], weapon: { type: "sword_1h", level: 1, atk: 25 } });
    expect(soulFits(soul, slotted)).toBe(true);
    expect(soulFits(soul, sword)).toBe(false);
    expect(soulFits(soul, gear("w3", ["armor"], {}, { souls: [null] }))).toBe(false);
    expect(fittingSouls([soul, bark], slotted).map((i) => i.uid)).toEqual(["a"]);
  });

  it("forge : composants manquants, chance avec éclats et élément, recettes du build", () => {
    const recipe = {
      id: "s1",
      item: sword,
      materials: [{ item: "def-b", name: "Écorce", quantity: 3 }],
      currency: 10,
      minLevel: 1,
      slotted: false,
      baseChance: 80,
    };
    expect(missingMaterials(recipe, [bark])).toEqual([{ name: "Écorce", missing: 2 }]);
    expect(missingMaterials(recipe, [{ ...bark, quantity: 3 }])).toEqual([]);
    expect(craftChance(recipe, 2, true)).toBe(25);
    expect(craftChance(recipe, 3, true)).toBe(10);
    expect(recipesForBuild([recipe, { ...recipe, id: "s2", item: axe }], "bulwark").map((r) => r.id)).toEqual(["s1"]);
  });

  it("objets gagnés entre deux inventaires", () => {
    const gained = gainedItems([potion, bark], [{ ...potion, quantity: 5 }, bark, sword]);
    expect([...gained]).toEqual([
      ["p", 2],
      ["s1", 1],
    ]);
  });
});

describe("barre de compétences", () => {
  it("compétences du build actif et du tronc commun de son rôle, par niveau de déblocage", () => {
    expect(barSkills(SKILLS, "bulwark").map((s) => s.id)).toEqual(["strike", "bash", "oak"]);
    expect(barSkills(SKILLS, "thunder").map((s) => s.id)).toEqual(["strike", "thunder", "oak"]);
    expect(barSkills(SKILLS, "volva").map((s) => s.id)).toEqual(["mend"]);
  });

  it("verrouillage et recharges en temps serveur", () => {
    const slots = skillBar(SKILLS, "bulwark", 2, { bash: 10_000 }, 7_500);
    expect(slots.map((s) => [s.key, s.skill.id, s.locked, s.cooldownMs])).toEqual([
      [1, "strike", false, 0],
      [2, "bash", false, 2500],
      [3, "oak", true, 0],
    ]);
    expect(slots[1]!.cooldownFraction).toBeCloseTo(0.5);
    expect(cooldownRemaining({ bash: 10_000 }, "bash", 12_000)).toBe(0);
  });

  it("recharge globale : affichée sur les compétences prêtes, sans masquer une recharge plus longue", () => {
    const slots = skillBar(SKILLS, "bulwark", 2, { bash: 10_000 }, 7_500, 7_750);
    expect(slots.map((s) => s.cooldownMs)).toEqual([250, 2500, 250]);
    expect(slots[0]!.cooldownFraction).toBeCloseTo(0.5);
    expect(slots[1]!.cooldownFraction).toBeCloseTo(0.5);
  });

  it("texte de recharge", () => {
    expect(formatCooldown(0)).toBe("");
    expect(formatCooldown(2100)).toBe("3");
    expect(formatCooldown(400)).toBe("0,4");
  });
});
