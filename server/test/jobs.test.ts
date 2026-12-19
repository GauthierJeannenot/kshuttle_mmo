/**
 * Métiers (contrat 2.11) : 6 classes de départ et 12 évolutions, niveau de métier, arbres de compétences
 * séparés, apprentissage, une classe par personnage et trois builds (2.20), et effets des compétences dans la simulation.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  attributePointsAt,
  AUTO_SKILL_SLOTS,
  BASE_CLASSES,
  baseClassOf,
  EFFECT_TICK_MS,
  EVOLUTIONS,
  isEvolution,
  jobXpToNext,
  JOBS,
  MAX_JOB_LEVEL,
  EVOLUTION_MIN_LEVEL,
  type Evolution,
  type Job,
} from "../../shared/protocol.ts";
import {
  addJobXp,
  addXp,
  createItem,
  equip,
  evolve,
  learnSkill,
  newCharacterData,
  normalizeBars,
  raiseAttribute,
  resetSkills,
  STARTER_WEAPON,
  resetAttributes,
  switchBuild,
  syncActivePreset,
  treeStates,
  unequip,
  unspent,
  wornByInactive,
  type CharacterData,
} from "../src/character.ts";
import { evolveForTest } from "./evolve-helper.ts";
import { xpToNext } from "../src/content/progression.ts";
import { SKILLS, SKILLS_BY_ID, treeOf, treeSkills } from "../src/content/skills.ts";
import { itemsToRows, parseAutoConfig, parseJobs, parsePresets, parseSkillOrder, parseSkills, rowsToItems } from "../src/persistence.ts";
import { World, type Monster, type Player } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";

const fresh = (job: Job = "archer"): CharacterData => {
  const c = newCharacterData("z", { x: 1.5, y: 1.5 }, baseClassOf(job));
  if (isEvolution(job)) {
    c.jobs[baseClassOf(job)] = { level: MAX_JOB_LEVEL, xp: 0 };
    evolveForTest(c, job as Evolution);
  }
  return c;
};

/** Monte un personnage au niveau `level`. */
function levelUp(c: CharacterData, level: number) {
  while (c.level < level) addXp(c, xpToNext(c.level) - c.xp);
}

/** Monte la classe active au niveau de métier `level`. */
function jobUp(c: CharacterData, level: number) {
  while ((c.jobs[c.job]?.level ?? 1) < level) addJobXp(c, jobXpToNext(c.job, c.jobs[c.job]!.level));
}

describe("catalogue des compétences", () => {
  it("18 classes, chacune avec son arbre ; prérequis du même arbre ou de la classe de départ", () => {
    assert.equal(JOBS.length, 18);
    assert.equal(BASE_CLASSES.length, 6);
    assert.equal(EVOLUTIONS.length, 12);
    for (const job of JOBS) {
      const tree = treeSkills(job);
      assert.ok(tree.length >= 5, job);
      // Assez de niveaux pour dépenser les 40 points.
      assert.ok(tree.reduce((n, s) => n + s.maxLevel, 0) >= MAX_JOB_LEVEL - 1, job);
      for (const s of tree) {
        for (const r of s.requires) {
          const req = SKILLS_BY_ID.get(r.skill);
          assert.ok(req && treeOf(req, job), `${s.id} → ${r.skill}`);
          assert.ok(r.level <= req.maxLevel, `${s.id} → ${r.skill} ${r.level}`);
        }
      }
    }
  });

  it("descriptions chiffrées pour chaque niveau ; l'attaque normale à part", () => {
    for (const s of SKILLS) {
      assert.equal(s.levels.length, s.maxLevel, s.id);
      for (const l of s.levels) assert.ok(l.description.length >= 5, s.id);
    }
    const attack = SKILLS_BY_ID.get("attack")!;
    assert.equal(attack.basic, true);
    assert.equal(attack.tree, null);
  });
});

describe("niveau de métier et points", () => {
  it("métier 1 à la création, 1 point par niveau, XP de métier de la classe active", () => {
    const c = fresh("archer");
    assert.deepEqual(c.jobs, { archer: { level: 1, xp: 0 } });
    assert.equal(treeStates(c).base.points, 0);
    assert.equal(learnSkill(c, "ash_arrow"), "not_enough_points");
    assert.deepEqual(addJobXp(c, jobXpToNext("archer", 1)), [2]);
    assert.equal(treeStates(c).base.points, 1);
    assert.equal(learnSkill(c, "ash_arrow"), "ok");
    assert.equal(treeStates(c).base.points, 0);
    assert.equal(treeStates(c).evolution, null);
  });

  it("refus : autre arbre, prérequis, niveau maximal ; remise à zéro gratuite", () => {
    const c = fresh("archer");
    jobUp(c, 20);
    assert.equal(learnSkill(c, "shield_bash"), "invalid_skill");
    assert.equal(learnSkill(c, "ullr_shot"), "invalid_skill", "arbre du Chasseur");
    assert.equal(learnSkill(c, "attack"), "invalid_skill");
    assert.equal(learnSkill(c, "frost_volley"), "requirements");
    for (let i = 0; i < 10; i++) assert.equal(learnSkill(c, "ash_arrow"), "ok");
    assert.equal(learnSkill(c, "ash_arrow"), "skill_max");
    assert.equal(learnSkill(c, "frost_volley"), "ok");
    c.autoCombat.config.skillOrder = ["ash_arrow", "frost_volley"];
    assert.equal(treeStates(c).base.points, 19 - 11);
    assert.equal(resetSkills(c, "base"), "ok");
    assert.equal(treeStates(c).base.points, 19);
    assert.deepEqual(c.autoCombat.config.skillOrder, []);
    assert.equal(resetSkills(c, "evolution"), "invalid_skill");
  });

  it("plus d'XP de métier au niveau maximal", () => {
    const c = fresh("thief");
    jobUp(c, MAX_JOB_LEVEL);
    assert.deepEqual(addJobXp(c, 1_000_000), []);
    assert.deepEqual(c.jobs.thief, { level: MAX_JOB_LEVEL, xp: 0 });
    assert.equal(treeStates(c).base.points, MAX_JOB_LEVEL - 1);
  });
});

describe("évolution", () => {
  it("seulement au métier maximal de la classe de départ et au niveau minimal ; arbre de départ séparé à 40 points", () => {
    const c = fresh("guardian");
    jobUp(c, MAX_JOB_LEVEL - 1);
    c.level = EVOLUTION_MIN_LEVEL;
    assert.equal(evolve(c, "bulwark"), "not_unlocked", "métier trop bas");
    jobUp(c, MAX_JOB_LEVEL);
    c.level = EVOLUTION_MIN_LEVEL - 1;
    assert.equal(evolve(c, "bulwark"), "not_unlocked", "niveau de base trop bas");
    c.level = EVOLUTION_MIN_LEVEL;
    assert.equal(evolve(c, "hunter"), "not_unlocked", "évolution d'une autre classe");
    learnSkill(c, "shield_bash");
    switchBuild(c, 2);
    learnSkill(c, "shield_bash");
    learnSkill(c, "shield_bash");
    assert.equal(evolve(c, "bulwark"), "ok");
    assert.equal(c.job, "bulwark");
    assert.equal(c.build, 2, "le build actif reste le même");
    assert.deepEqual(c.jobs.bulwark, { level: 1, xp: 0 });
    const t = treeStates(c);
    assert.deepEqual(t.base.levels, { shield_bash: 2 }, "chaque build garde son arbre de départ");
    assert.equal(t.base.points, MAX_JOB_LEVEL - 1 - 2);
    assert.equal(t.evolution?.points, 0);
    assert.equal(learnSkill(c, "oak_wall"), "not_enough_points");
    jobUp(c, 3);
    assert.equal(learnSkill(c, "oak_wall"), "ok");
    assert.equal(learnSkill(c, "sowilo_strike"), "requirements");
    switchBuild(c, 0);
    assert.deepEqual(treeStates(c).base.levels, { shield_bash: 1 }, "build 1 : son arbre de départ, évolution vierge");
    assert.deepEqual(treeStates(c).evolution?.levels, {});
    assert.equal(evolve(c, "thunder"), "not_unlocked", "évolution définitive : pas l'autre");
  });

  it("l'équipement que l'évolution ne peut pas porter quitte tous les builds", () => {
    // Ragnarok : le Voleur manie la hache, pas le Malandrin.
    const c = fresh("thief");
    jobUp(c, MAX_JOB_LEVEL);
    c.level = EVOLUTION_MIN_LEVEL;
    const blade = createItem("hand_axe");
    c.inventory.push(blade);
    assert.equal(equip(c, blade.uid), "ok");
    switchBuild(c, 1);
    assert.equal(equip(c, blade.uid), "ok", "deux builds portent la hache");
    assert.equal(evolve(c, "vargr"), "ok");
    assert.equal(c.equipment.weapon, undefined, "le Vargr ne porte pas de hache");
    assert.deepEqual(c.wardrobe, []);
    assert.ok(c.inventory.some((i) => i.uid === blade.uid), "la hache revient à l'inventaire");
    switchBuild(c, 0);
    assert.equal(c.equipment.weapon, undefined);
  });
});

describe("builds (2.20)", () => {
  it("chaque build a ses propres attributs, avec tous les points de son niveau ; remise à zéro gratuite", () => {
    const c = fresh("archer");
    levelUp(c, 3);
    assert.equal(raiseAttribute(c, "dex", 4), "ok"); // 1 → 5 : 4 × 2 points
    assert.equal(unspent(c), attributePointsAt(3) - 8);
    switchBuild(c, 1);
    assert.equal(c.job, "archer");
    assert.equal(unspent(c), attributePointsAt(3), "le build 2 a tous ses points");
    assert.equal(c.attributes.dex, 1);
    levelUp(c, 4);
    switchBuild(c, 0);
    assert.equal(c.attributes.dex, 5, "le build 1 retrouve sa répartition");
    assert.equal(unspent(c), attributePointsAt(4) - 8);
    resetAttributes(c);
    assert.equal(c.attributes.dex, 1);
    assert.equal(unspent(c), attributePointsAt(4), "points rendus");
  });

  it("l'ordre des compétences suit le build, les cibles restent communes", () => {
    const c = fresh("archer");
    c.autoCombat.config.skillOrder = ["ash_arrow"];
    c.autoCombat.config.targets = ["moss_wight"];
    switchBuild(c, 1);
    assert.deepEqual(c.autoCombat.config.skillOrder, []);
    assert.deepEqual(c.autoCombat.config.targets, ["moss_wight"]);
    switchBuild(c, 0);
    assert.deepEqual(c.autoCombat.config.skillOrder, ["ash_arrow"]);
  });

  it("un objet peut être porté par plusieurs builds ; il ne revient à l'inventaire que s'il n'est plus porté", () => {
    const c = fresh("guardian");
    c.equipment.weapon = undefined;
    const blade = createItem("ash_blade");
    const other = createItem("ash_blade");
    c.inventory.push(blade, other);
    assert.equal(equip(c, blade.uid), "ok");
    switchBuild(c, 1);
    assert.equal(c.equipment.weapon, undefined);
    assert.deepEqual(c.wardrobe.map((i) => i.uid), [blade.uid]);
    assert.deepEqual(wornByInactive(c, blade.uid), [0]);
    assert.equal(equip(c, blade.uid), "ok", "le build 2 porte aussi l'épée");
    assert.equal(equip(c, other.uid), "ok");
    assert.deepEqual(c.wardrobe.map((i) => i.uid), [blade.uid]);
    assert.equal(unequip(c, "weapon"), "ok");
    assert.ok(c.inventory.some((i) => i.uid === other.uid));
    switchBuild(c, 0);
    assert.equal(c.equipment.weapon?.uid, blade.uid);
  });

  it("une classe ne porte pas les armes d'une autre (wrong_job)", () => {
    const c = fresh("archer");
    const blade = createItem("ash_blade");
    c.inventory.push(blade);
    assert.equal(equip(c, blade.uid), "wrong_job");
  });
});

describe("persistance des métiers", () => {
  it("garde-robe, préréglages, niveaux et compétences survivent à la sauvegarde", () => {
    const c = fresh("guardian");
    c.equipment.weapon = undefined;
    const blade = createItem("ash_blade");
    c.inventory.push(blade);
    equip(c, blade.uid);
    jobUp(c, 5);
    learnSkill(c, "shield_bash");
    switchBuild(c, 1);
    syncActivePreset(c);
    const back = rowsToItems(itemsToRows(c));
    assert.deepEqual(back.wardrobe.map((i) => i.uid), [blade.uid]);
    const jobs = parseJobs(JSON.parse(JSON.stringify(c.jobs)));
    assert.deepEqual(jobs.guardian, { level: 5, xp: 0 });
    const presets = parsePresets(JSON.parse(JSON.stringify(c.presets)), c.level, c.job, jobs);
    assert.equal(presets.length, 3);
    assert.equal(presets[0]?.equipment.weapon, blade.uid);
    assert.deepEqual(presets[0]?.skills.base, { shield_bash: 1 });
    assert.deepEqual(presets[1]?.skills.base, {});
  });

  it("valeurs invalides écartées : arbre trop cher ou étranger vidé, barre et liste rangées", () => {
    const jobs = parseJobs({ archer: { level: 3, xp: 2 }, nope: { level: 3, xp: 0 }, mage: { level: 99, xp: 0 } });
    assert.deepEqual(jobs, { archer: { level: 3, xp: 2 }, mage: { level: MAX_JOB_LEVEL, xp: 0 } });
    assert.deepEqual(parseSkills({ base: { ash_arrow: 2 } }, "archer", jobs).base, { ash_arrow: 2 });
    assert.deepEqual(parseSkills({ base: { ash_arrow: 3 } }, "archer", jobs).base, {}, "3 points pour 2");
    assert.deepEqual(parseSkills({ base: { shield_bash: 1 } }, "archer", jobs).base, {}, "autre arbre");
    const order = parseSkillOrder(["a", "ash_arrow", "attack", "frost_volley", "ash_arrow", "eir_blessing"]);
    assert.deepEqual(order, ["ash_arrow", "attack", "frost_volley", "eir_blessing"]);
    // Ancienne barre à 6 : le renfort passe dans la liste de soutien, l'attaque normale sort.
    assert.deepEqual(parseAutoConfig({ skillOrder: order } as never).supportOrder, ["eir_blessing"]);
    assert.deepEqual(parseAutoConfig({ skillOrder: order } as never).skillOrder, ["ash_arrow", "frost_volley"]);
  });
});

// Salle ouverte : joueur en (1.5, 1.5), trois vættelins proches les uns des autres.
const MAP = ["##########", "#P..ww...#", "#....w...#", "#........#", "##########"];
const zone = zoneFromMap("t", "Test", MAP, { w: "moss_wight" });

function addPlayer(world: World, id: number, job: Job, skills: Record<string, number> = {}, level = 1): Player {
  const data = newCharacterData("t", zone.playerSpawn, baseClassOf(job));
  levelUp(data, level);
  if (isEvolution(job)) {
    data.jobs[baseClassOf(job)] = { level: MAX_JOB_LEVEL, xp: 0 };
    evolveForTest(data, job as Evolution);
  }
  for (const [skill, lv] of Object.entries(skills)) data.skills[treeOf(SKILLS_BY_ID.get(skill)!, job)!][skill] = lv;
  // Barre unique : les compétences apprises sont posées sur la barre (ou la liste de soutien).
  Object.assign(data.autoCombat.config, normalizeBars(Object.keys(skills), []));
  data.equipment.weapon = createItem(STARTER_WEAPON[baseClassOf(job)]);
  return world.addPlayer({ characterId: id, name: `J${id}`, data });
}

function setup(job: Job, skills: Record<string, number>, level = 1) {
  const world = new World(zone, { rng: () => 0.1, partyOf: (id) => (["p1", "p2"].includes(id) ? ["p1", "p2"] : null) });
  const p = addPlayer(world, 1, job, skills, level);
  const monsters = world.allMonsters() as Monster[];
  return { world, p, monsters };
}

function ticks(world: World, n: number) {
  for (let i = 0; i < n; i++) world.step();
}

/** Laisse finir l'incantation en cours du joueur. */
function finishCast(world: World, p: Player) {
  for (let i = 0; i < 20 * 10 && p.casting; i++) world.step();
  assert.equal(p.casting, null, "incantation terminée");
}

const TICKS_PER_EFFECT = Math.round(EFFECT_TICK_MS / 50);

describe("effets des compétences", () => {
  it("seules les compétences apprises des arbres de la classe sont utilisables", () => {
    const { world, p, monsters } = setup("hunter", { ash_arrow: 1, mist_piercer: 1 });
    const m = monsters[0]!;
    assert.equal(world.useSkill(p.id, "kenaz_rune", m.id), "not_unlocked");
    assert.equal(world.useSkill(p.id, "frost_volley", m.id), "not_unlocked");
    assert.equal(world.useSkill(p.id, "mist_piercer", m.id), "ok", "compétence de l'évolution");
  });

  it("zone autour de la cible : touche les monstres libres, pas ceux d'un autre joueur", () => {
    const { world, p, monsters } = setup("runecaster", { hel_mire: 1 });
    const other = addPlayer(world, 3, "archer");
    const [a, b, c] = monsters as [Monster, Monster, Monster];
    p.data.autoCombat.config.retaliate = false; // pas de riposte (2.24)
    b.taggedBy = other.id;
    a.pos = { x: 5.5, y: 2.5 };
    b.pos = { x: 6.5, y: 2.5 };
    c.pos = { x: 5.5, y: 3.5 };
    assert.equal(world.useSkill(p.id, "hel_mire", a.id), "ok");
    const snap = world.snapshot(0);
    const debuffed = (m: Monster) => (snap.find((e) => e.id === m.id)!.debuffs?.length ?? 0) > 0;
    assert.ok(debuffed(a) && debuffed(c), "la cible et le monstre libre voisin");
    assert.ok(!debuffed(b), "le monstre d'un autre joueur est épargné");
    ticks(world, 20 * 6);
    assert.equal(world.snapshot().find((e) => e.id === a.id)!.debuffs, undefined, "expiré");
  });

  it("dégâts sur la durée : un coup par intervalle", () => {
    const { world, p, monsters } = setup("alchemist", { fire_bomb: 1 }, 10);
    const m = monsters[0]!;
    m.pos = { x: 3.5, y: 1.5 };
    m.hp = m.maxHp = 100_000;
    assert.equal(world.useSkill(p.id, "fire_bomb", m.id), "ok");
    finishCast(world, p);
    world.drainEvents();
    ticks(world, TICKS_PER_EFFECT * 4 + 2);
    const dots = world.drainEvents().filter((e) => e.kind === "damage" && e.target === m.id && e.skill === "fire_bomb");
    assert.ok(dots.length >= 3, `${dots.length} coups`);
    assert.equal(m.taggedBy, p.id);
  });

  it("soin sur la durée de zone : soigne le groupe à chaque intervalle", () => {
    const { world, p } = setup("volva", { urd_spring: 1 }, 10);
    const ally = addPlayer(world, 2, "guardian", {}, 20);
    ally.hp = 20;
    ally.lastDamagedAt = world.time + 1000;
    ally.pos = { ...p.pos };
    assert.equal(world.useSkill(p.id, "urd_spring", ally.id), "ok");
    finishCast(world, p);
    assert.equal(world.selfState(ally, 0).hots.length, 1);
    world.drainEvents();
    ticks(world, TICKS_PER_EFFECT * 3 + 2);
    assert.ok(world.drainEvents().filter((e) => e.kind === "heal" && e.target === ally.id).length >= 3);
  });

  it("chant : renforce le groupe proche, pas les autres ; changer de build vide les renforts", () => {
    const { world, p } = setup("skald", { lyre_lesson: 1, dissonance: 3, wind_tune: 1 });
    // Ragnarok : les chants exigent un instrument en main.
    assert.equal(world.useSkill(p.id, "wind_tune", null), "wrong_weapon");
    const fiddle = createItem("maple_fiddle");
    p.data.inventory.push(fiddle);
    assert.equal(world.equipItem(p.id, fiddle.uid), "ok");
    const ally = addPlayer(world, 2, "archer");
    const stranger = addPlayer(world, 3, "archer");
    assert.equal(world.useSkill(p.id, "wind_tune", null), "ok");
    assert.ok(ally.buffs.length > 0, "allié du groupe");
    assert.equal(stranger.buffs.length, 0, "hors groupe");
    assert.ok(p.buffs.length > 0);
    p.lastAttackAt = p.lastDamagedAt = -Infinity;
    assert.equal(world.setBuild(p.id, 1), "ok");
    assert.equal(p.buffs.length, 0);
    assert.equal(world.selfState(p, 0).job, "skald");
  });

  it("compagnon : l'homoncule (2.21) apparaît sur la carte, rattaché à son maître", () => {
    const { world, p } = setup("alchemist", { mokkurkalfi_call: 1 });
    // Sans homoncule créé : Appel refusé.
    assert.equal(world.useSkill(p.id, "mokkurkalfi_call", null), "conditions");
    assert.equal(world.homunCreate(p.id, "hrafn"), "ok");
    const homun = world.snapshot().find((e) => e.kind === "companion");
    assert.ok(homun, "homoncule visible");
    assert.equal(homun.owner, p.id);
    assert.equal(homun.companionType, "homunculus");
    assert.deepEqual(homun.homun, { species: "hrafn", evolved: false });
    // Appel : le renvoie, puis le rappelle.
    assert.equal(world.useSkill(p.id, "mokkurkalfi_call", null), "ok");
    finishCast(world, p);
    assert.equal(world.snapshot().filter((e) => e.kind === "companion").length, 0);
  });

  it("le gardien en auto va au contact et utilise sa compétence apprise", () => {
    const { world, p } = setup("guardian", { shield_bash: 1 });
    world.learn(p.id, "shield_bash"); // sans point : refusé, l'ordre reste à remplir à la main
    world.setAutoConfig(p.id, { ...p.data.autoCombat.config, skillOrder: ["shield_bash"] });
    world.setAutoEnabled(p.id, true);
    ticks(world, 20 * 6);
    const strikes = world.drainEvents().filter((e) => e.kind === "skill" && e.source === p.id && e.skill === "shield_bash");
    assert.ok(strikes.length > 0, "Coup de bouclier utilisé");
  });

  it("apprendre une compétence la pose sur la barre, ou dans la liste de soutien pour un renfort", () => {
    const { world, p } = setup("mage", {});
    jobUp(p.data, 10);
    assert.equal(world.learn(p.id, "kenaz_rune"), "ok");
    assert.equal(world.learn(p.id, "kenaz_rune"), "ok");
    assert.equal(world.learn(p.id, "seidr_mantle"), "ok");
    assert.deepEqual(p.data.autoCombat.config.skillOrder, ["kenaz_rune"]);
    assert.deepEqual(p.data.autoCombat.config.supportOrder, ["seidr_mantle"]);
    assert.equal(world.selfState(p, 0).skills.base.points, 9 - 3);
  });
});

describe("barre de 5 et liste de soutien (Ragnarok 3)", () => {
  it("les renforts sont marqués, les soins et postures de combat non", () => {
    assert.equal(SKILLS_BY_ID.get("eir_blessing")!.support, true);
    assert.equal(SKILLS_BY_ID.get("fire_endow")!.support, true);
    assert.equal(SKILLS_BY_ID.get("disir_veil")!.support, true);
    assert.equal(SKILLS_BY_ID.get("eir_breath")!.support, undefined);
    assert.equal(SKILLS_BY_ID.get("thrud_counter")!.support, undefined);
    assert.equal(SKILLS_BY_ID.get("ash_arrow")!.support, undefined);
  });

  it("la configuration range les renforts dans la liste, 5 au plus de chaque côté", () => {
    const bars = normalizeBars(["eir_blessing", "ash_arrow", "attack", "nope", "ash_arrow"], ["eir_breath", "hermod_haste"]);
    assert.deepEqual(bars, { skillOrder: ["eir_breath", "ash_arrow"], supportOrder: ["hermod_haste", "eir_blessing"] });
    const many = normalizeBars(["kenaz_rune", "isa_rune", "thurisaz_rune", "hagalaz_rune", "frost_volley", "ash_arrow"], []);
    assert.equal(many.skillOrder.length, AUTO_SKILL_SLOTS);
  });

  it("une compétence apprise hors de la barre ne se lance pas", () => {
    const { world, p, monsters } = setup("archer", { ash_arrow: 1 });
    p.data.autoCombat.config.skillOrder = [];
    assert.equal(world.useSkill(p.id, "ash_arrow", monsters[0]!.id), "not_on_bar");
  });

  it("le bouton de soutien lance toute la liste à la suite", () => {
    const { world, p } = setup("support", { eir_blessing: 1, hermod_haste: 1, sif_aegis: 1 });
    assert.deepEqual(p.data.autoCombat.config.supportOrder, ["eir_blessing", "hermod_haste", "sif_aegis"]);
    assert.equal(world.useSupport(p.id), "ok");
    ticks(world, 20 * 10);
    const has = (id: string) => p.buffs.some((b) => b.skill === id);
    assert.ok(has("eir_blessing") && has("hermod_haste") && has("sif_aegis"), "trois renforts posés");
  });

  it("l'auto-combat relance seul un renfort de la liste qui a expiré, même hors combat", () => {
    const { world, p } = setup("support", { eir_blessing: 1 });
    world.setAutoConfig(p.id, { ...p.data.autoCombat.config, targets: [] });
    world.setAutoEnabled(p.id, true);
    ticks(world, 20 * 3);
    assert.ok(p.buffs.some((b) => b.skill === "eir_blessing"), "renfort posé");
    p.buffs = [];
    ticks(world, 20 * 5);
    assert.ok(p.buffs.some((b) => b.skill === "eir_blessing"), "renfort relancé");
  });
});
