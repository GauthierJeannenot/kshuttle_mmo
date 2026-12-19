/**
 * Armes de Ragnarok pour toutes les classes (contrat 2.23, choix de Gauthier des 18 et 19/12/2026) : listes d'armes
 * de Ragnarok, nouveaux types, Valkyrie aux gantelets, Lame d'ombre à deux armes, compétences en Ragnarok strict.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { baseClassOf, isEvolution, JOB_WEAPONS, MAX_JOB_LEVEL, SIZE_MODIFIER, TWO_HANDED, type Evolution, type Job } from "../../shared/protocol.ts";
import { computeStats, createItem, dropUnwearable, equip, newCharacterData, unequip, type CharacterData } from "../src/character.ts";
import { SKILLS_BY_ID, treeOf } from "../src/content/skills.ts";
import { World, type Monster } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";
import { evolveForTest } from "./evolve-helper.ts";

const MAP = ["############", "#P..ww.....#", "#....w.....#", "#..........#", "############"];
const zone = zoneFromMap("t", "Test", MAP, { w: "moss_wight" });

function character(job: Job, skills: Record<string, number> = {}, level = 30): CharacterData {
  const data = newCharacterData("t", zone.playerSpawn, baseClassOf(job));
  if (isEvolution(job)) {
    data.jobs[baseClassOf(job)] = { level: MAX_JOB_LEVEL, xp: 0 };
    evolveForTest(data, job as Evolution);
  }
  data.level = level;
  for (const [skill, lv] of Object.entries(skills)) data.skills[treeOf(SKILLS_BY_ID.get(skill)!, job)!][skill] = lv;
  return data;
}

function give(c: CharacterData, def: string) {
  const item = createItem(def);
  c.inventory.push(item);
  return item;
}

describe("armes de Ragnarok (2.23)", () => {
  it("listes de Ragnarok : épéiste à toutes les armes de mêlée, Valkyrie aux gantelets, voleur à la hache", () => {
    assert.deepEqual([...JOB_WEAPONS.thunder].sort(), ["axe_1h", "axe_2h", "dagger", "mace", "spear_1h", "spear_2h", "sword_1h", "sword_2h"]);
    assert.deepEqual([...JOB_WEAPONS.valkyrie].sort(), ["knuckle", "mace", "staff"]);
    assert.ok(JOB_WEAPONS.thief.includes("axe_1h") && !JOB_WEAPONS.vargr.includes("axe_1h"));
    assert.ok(JOB_WEAPONS.volva.includes("book") && JOB_WEAPONS.hunter.includes("dagger"));
    assert.ok(TWO_HANDED.includes("sword_2h") && TWO_HANDED.includes("spear_2h") && !TWO_HANDED.includes("knuckle"));
    assert.deepEqual(SIZE_MODIFIER.knuckle, { small: 100, medium: 75, large: 50 });
  });

  it("Valkyrie : gantelets et bouclier ensemble ; l'épée ne se porte plus et quitte l'équipement au chargement", () => {
    const c = character("valkyrie");
    const fists = give(c, "iron_knuckles");
    const targe = give(c, "barrow_targe");
    const sword = give(c, "ash_blade");
    assert.equal(equip(c, fists.uid), "ok");
    assert.equal(equip(c, targe.uid), "ok");
    assert.equal(equip(c, sword.uid), "wrong_job");
    // Une Valkyrie sauvegardée avec son ancienne épée.
    c.equipment.weapon = sword;
    c.inventory = c.inventory.filter((i) => i.uid !== sword.uid);
    assert.equal(dropUnwearable(c), 1);
    assert.equal(c.equipment.weapon, undefined);
  });

  it("Poigne de valkyrie : +3 ATK par niveau aux gantelets comme à mains nues", () => {
    const bare = character("valkyrie");
    const gripped = character("valkyrie", { valkyrie_grip: 10 });
    assert.equal(computeStats(gripped).derived.atk - computeStats(bare).derived.atk, 30);
    const fists = give(gripped, "iron_knuckles");
    const bareWithFists = character("valkyrie");
    equip(bareWithFists, give(bareWithFists, "iron_knuckles").uid);
    equip(gripped, fists.uid);
    assert.equal(computeStats(gripped).derived.atk - computeStats(bareWithFists).derived.atk, 30);
  });

  it("épée à deux mains : retire le bouclier ; Maîtrise à deux mains ne vaut plus pour la hache", () => {
    const c = character("thunder", { twohand_mastery: 10 });
    const axe = give(c, "rime_axe");
    assert.equal(equip(c, axe.uid), "ok");
    const withAxe = computeStats(c).derived.atk;
    const greatsword = give(c, "black_iron_greatsword");
    assert.equal(equip(c, greatsword.uid), "ok");
    assert.equal(computeStats(c).derived.atk - withAxe, 40, "+4 ATK par niveau à l'épée à deux mains seulement");
  });
});

describe("Lame d'ombre à deux armes (2.23)", () => {
  it("main gauche : arme de DUAL_WIELD seulement, avec une arme à une main en main droite", () => {
    const c = character("shadowblade");
    const right = give(c, "rime_dirk");
    const left = give(c, "bog_cutter");
    const katar = give(c, "barrow_katar");
    assert.equal(equip(c, left.uid, true), "invalid_item", "rien en main droite");
    assert.equal(equip(c, right.uid), "ok");
    assert.equal(equip(c, left.uid, true), "ok");
    assert.equal(c.equipment.shield?.uid, left.uid);
    const s = computeStats(c);
    assert.equal(s.offhand, "dagger");
    assert.equal(s.derived.offhandAtk, 30);
    assert.equal(s.derived.weaponAtk, 47);
    // Le katar (deux mains) retire l'arme de la main gauche.
    assert.equal(equip(c, katar.uid), "ok");
    assert.equal(c.equipment.shield, undefined);
    assert.equal(computeStats(c).derived.offhandAtk, undefined);
    // Les autres classes n'ont pas de main gauche.
    const t = character("thief");
    equip(t, give(t, "rime_dirk").uid);
    assert.equal(equip(t, give(t, "bog_cutter").uid, true), "invalid_item");
  });

  it("ASPD à deux armes : (délai droite + délai gauche) × 0,7 ; déséquiper la main droite libère la gauche", () => {
    const c = character("shadowblade");
    c.attributes.agi = 1;
    c.attributes.dex = 1;
    const right = give(c, "rime_dirk");
    equip(c, right.uid);
    const one = computeStats(c).derived.aspd;
    equip(c, give(c, "black_iron_blade").uid, true);
    // Dague 500 + épée 650 → 805 : plus lent qu'une dague seule (500).
    assert.ok(computeStats(c).derived.aspd < one);
    assert.equal(unequip(c, "weapon"), "ok");
    assert.equal(c.equipment.shield, undefined);
  });

  it("chaque main frappe à l'attaque normale ; Maîtrise de la main gauche augmente son coup", () => {
    const hits = (skills: Record<string, number>) => {
      const world = new World(zone, { rng: () => 0.5 });
      const data = character("shadowblade", skills);
      data.attributes.str = 50;
      data.attributes.dex = 90;
      equip(data, give(data, "rime_dirk").uid);
      equip(data, give(data, "rime_dirk").uid, true);
      const p = world.addPlayer({ characterId: 1, name: "A", data });
      const m = (world.allMonsters() as Monster[])[0]!;
      m.hp = m.maxHp = 1_000_000;
      m.pos = { x: p.pos.x + 1, y: p.pos.y };
      world.drainEvents();
      assert.equal(world.useSkill(p.id, "attack", m.id), "ok");
      return world.drainEvents().filter((e) => e.kind === "damage" && e.target === m.id).map((e) => (e as { amount: number }).amount);
    };
    const base = hits({});
    assert.equal(base.length, 2, "un coup par main");
    const mastered = hits({ dual_wield: 5, left_hand: 5 });
    assert.equal(mastered.length, 2);
    assert.ok(mastered[0]! > base[0]! && mastered[1]! > base[1]!, `${base} → ${mastered}`);
  });
});

describe("compétences liées à une arme : Ragnarok strict (19/12/2026)", () => {
  it("Spear Quicken à la lance à deux mains, Pierce à la lance, chants à l'instrument", () => {
    const need = (id: string) => SKILLS_BY_ID.get(id)!.levels[0]!.needs.weapons;
    assert.deepEqual(need("gungnir_haste"), ["spear_2h"]);
    assert.deepEqual(need("thunder_hammer"), ["spear_1h", "spear_2h"]);
    assert.deepEqual(need("mjolnir_wave"), ["spear_1h", "spear_2h"]);
    assert.deepEqual(need("modi_rage"), ["sword_2h"]);
    assert.deepEqual(need("wind_tune"), ["instrument"]);
    assert.deepEqual(need("dissonance"), ["instrument"]);
  });
});
