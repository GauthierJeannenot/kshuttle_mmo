import { describe, expect, it } from "vitest";
import { candidatesFor, equipmentSlots, formatStats, gainedItems, isEquippable, sortInventory, statDelta } from "../src/game/inventory";
import { barSkills, cooldownRemaining, formatCooldown, skillBar } from "../src/game/skills";
import { item, SKILLS } from "./helpers";

describe("inventaire", () => {
  const sword = item("s1", { name: "Épée", kind: "equipment", slot: "weapon", rarity: "rare", stats: { atk: 18, matk: 1 } });
  const axe = item("s2", { name: "Hache", kind: "equipment", slot: "weapon", rarity: "common", stats: { atk: 12, def: 1 } });
  const potion = item("p", { name: "Potion", kind: "consumable", quantity: 3 });
  const soul = item("a", { name: "Âme", kind: "soul", rarity: "legendary" });
  const bark = item("b", { name: "Écorce", kind: "material" });

  it("tri : équipement, consommables, matériaux, âmes ; rareté décroissante", () => {
    expect(sortInventory([soul, bark, axe, potion, sword]).map((i) => i.uid)).toEqual(["s1", "s2", "p", "b", "a"]);
  });

  it("équipable seulement avec un emplacement", () => {
    expect(isEquippable(sword)).toBe(true);
    expect(isEquippable(potion)).toBe(false);
    expect(isEquippable(item("x", { kind: "equipment" }))).toBe(false);
  });

  it("comparaison avec l'objet porté", () => {
    expect(statDelta(sword, axe)).toEqual({ atk: 6, def: -1, matk: 1 });
    expect(statDelta(sword, undefined)).toEqual({ atk: 18, matk: 1 });
    expect(formatStats(statDelta(sword, axe))).toBe("ATK +6, MATK +1, DEF −1 %");
    // Attributs d'abord ; critique en dixièmes de % ; incantation affichée comme une réduction.
    expect(formatStats({ crit: 30, luk: 2, castPct: 10, maxHpPct: 5 })).toBe("CHA +2, PV max +5 %, Critique +3 %, Incantation −10 %");
  });

  it("emplacements dans l'ordre, candidats par emplacement", () => {
    const slots = equipmentSlots({ weapon: sword });
    expect(slots.map((s) => s.slot)).toEqual(["weapon", "head", "body", "hands", "feet", "accessory"]);
    expect(slots[0]!.item?.uid).toBe("s1");
    expect(candidatesFor([potion, axe, sword], "weapon").map((i) => i.uid)).toEqual(["s1", "s2"]);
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
