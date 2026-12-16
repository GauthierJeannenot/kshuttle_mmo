/**
 * Builds (contrat 2.5) : préréglages complets, équipement partagé entre builds, compétences
 * de tronc commun et de build, effets de zone, sur la durée, affaiblissements, vol de vie.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { attributePointsAt, EFFECT_TICK_MS, type Build } from "../../shared/protocol.ts";
import { addXp, createItem, equip, newCharacterData, raiseAttribute, switchBuild, syncActivePreset, unequip, unspent, wornByInactive } from "../src/character.ts";
import { baseAttributes } from "../src/combat/stats.ts";
import { BUILDS, xpToNext } from "../src/content/progression.ts";
import { defaultSkillOrder, SKILLS, skillUsableBy } from "../src/content/skills.ts";
import { itemsToRows, parsePresets, rowsToItems } from "../src/persistence.ts";
import { World, type Monster, type Player } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";

const fresh = (build: Build = "hunter") => newCharacterData("z", { x: 1.5, y: 1.5 }, build);

/** Monte un personnage au niveau `level`. */
function levelUp(c: ReturnType<typeof fresh>, level: number) {
  while (c.level < level) addXp(c, xpToNext(c.level) - c.xp);
}

describe("compétences des builds", () => {
  it("30 compétences : par rôle 2 de tronc commun, 4 par build, paliers 1, 4, 8, 14, 22", () => {
    assert.equal(SKILLS.length, 30);
    for (const b of BUILDS) {
      const own = SKILLS.filter((s) => s.build === b);
      assert.deepEqual(own.map((s) => s.unlockLevel).sort((x, y) => x - y), [1, 8, 14, 22], b);
      const usable = SKILLS.filter((s) => skillUsableBy(s, b));
      assert.equal(usable.length, 6, b);
      assert.deepEqual(usable.filter((s) => s.build === null).map((s) => s.unlockLevel).sort(), [1, 4]);
      assert.deepEqual(new Set(defaultSkillOrder(b)), new Set(usable.map((s) => s.id)));
    }
  });

  it("descriptions chiffrées, zones annoncées", () => {
    for (const s of SKILLS) assert.ok(s.description.length > 20, s.id);
    const storm = SKILLS.find((s) => s.id === "rune_storm")!;
    assert.ok(storm.area && storm.description.includes("autour de la cible"));
    const baldr = SKILLS.find((s) => s.id === "baldr_light")!;
    assert.match(baldr.description, /dégâts sacrés/);
    assert.match(baldr.description, /soignent vous et les joueurs/);
  });
});

describe("préréglages par build", () => {
  it("chaque build a ses propres attributs, avec tous les points de son niveau", () => {
    const c = fresh("hunter");
    levelUp(c, 3);
    assert.equal(unspent(c), attributePointsAt(3));
    assert.equal(raiseAttribute(c, "dex", 4), "ok"); // 1 → 5 : 4 × 2 points
    assert.equal(unspent(c), attributePointsAt(3) - 8);
    switchBuild(c, "runecaster");
    assert.equal(unspent(c), attributePointsAt(3), "le Runiste a tous ses points");
    assert.equal(c.attributes.dex, 1);
    levelUp(c, 4);
    switchBuild(c, "hunter");
    assert.equal(c.attributes.dex, 5, "le Chasseur retrouve sa répartition");
    assert.equal(unspent(c), attributePointsAt(4) - 8);
  });

  it("l'ordre des compétences suit le build", () => {
    const c = fresh("hunter");
    c.autoCombat.config.skillOrder = ["ullr_shot"];
    c.autoCombat.config.targets = ["moss_wight"];
    switchBuild(c, "volva");
    assert.deepEqual(c.autoCombat.config.skillOrder, []);
    assert.deepEqual(c.autoCombat.config.targets, ["moss_wight"], "les cibles restent communes");
    switchBuild(c, "hunter");
    assert.deepEqual(c.autoCombat.config.skillOrder, ["ullr_shot"]);
  });

  it("un objet peut être porté par plusieurs builds ; il ne revient à l'inventaire que s'il n'est plus porté", () => {
    const c = fresh("valkyrie");
    c.equipment.weapon = undefined; // sans l'arme de départ
    const blade = createItem("ash_blade");
    const spear = createItem("ironwood_spear");
    c.inventory.push(blade, spear);
    assert.equal(equip(c, blade.uid), "ok");
    switchBuild(c, "bulwark");
    assert.equal(c.equipment.weapon, undefined, "le Rempart n'a rien d'équipé");
    assert.deepEqual(c.wardrobe.map((i) => i.uid), [blade.uid], "la lame est dans la garde-robe");
    assert.deepEqual(wornByInactive(c, blade.uid), ["valkyrie"]);
    // Le Rempart équipe la même lame, directement depuis la garde-robe.
    assert.equal(equip(c, blade.uid), "ok");
    assert.equal(c.equipment.weapon?.uid, blade.uid);
    assert.equal(c.wardrobe.length, 0);
    // Il prend la lance : la lame, encore portée par la Valkyrie, retourne en garde-robe.
    assert.equal(equip(c, spear.uid), "ok");
    assert.deepEqual(c.wardrobe.map((i) => i.uid), [blade.uid]);
    assert.ok(!c.inventory.some((i) => i.uid === blade.uid));
    // La lance n'est portée que par le Rempart : la retirer la renvoie à l'inventaire.
    assert.equal(unequip(c, "weapon"), "ok");
    assert.ok(c.inventory.some((i) => i.uid === spear.uid));
    switchBuild(c, "valkyrie");
    assert.equal(c.equipment.weapon?.uid, blade.uid, "la Valkyrie a gardé sa lame");
    assert.equal(c.wardrobe.length, 0);
  });

  it("un build ne porte pas les armes d'un autre (wrong_build)", () => {
    const c = fresh("hunter");
    const blade = createItem("ash_blade");
    c.inventory.push(blade);
    assert.equal(equip(c, blade.uid), "wrong_build");
    assert.ok(c.inventory.some((i) => i.uid === blade.uid));
  });

  it("conversion en lignes : garde-robe et préréglages survivent à la sauvegarde", () => {
    const c = fresh("valkyrie");
    c.equipment.weapon = undefined;
    const blade = createItem("ash_blade");
    c.inventory.push(blade);
    equip(c, blade.uid);
    switchBuild(c, "bulwark");
    syncActivePreset(c);
    const back = rowsToItems(itemsToRows(c));
    assert.deepEqual(back.wardrobe.map((i) => i.uid), [blade.uid]);
    assert.deepEqual(back.inventory, []);
    const presets = parsePresets(JSON.parse(JSON.stringify(c.presets)), c.level, {});
    assert.equal(presets.valkyrie.equipment.weapon, blade.uid);
  });

  it("préréglages manquants (personnage d'avant les builds) : tous les points et l'équipement actif", () => {
    const presets = parsePresets({}, 5, { weapon: "u1" });
    for (const b of BUILDS) {
      assert.deepEqual(presets[b].attributes, baseAttributes());
      assert.equal(presets[b].equipment.weapon, "u1");
    }
  });
});

// Salle ouverte : joueur en (1.5, 1.5), trois vættelins proches les uns des autres.
const MAP = ["##########", "#P..ww...#", "#....w...#", "#........#", "##########"];
const zone = zoneFromMap("t", "Test", MAP, { w: "moss_wight" });

function setup(build: Build, level = 1) {
  const world = new World(zone, { rng: () => 0.1 });
  const data = newCharacterData("t", zone.playerSpawn, build);
  levelUp(data, level);
  const p = world.addPlayer({ characterId: 1, name: "J1", data });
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
  it("set_build : seules les compétences du build et du tronc commun sont utilisables", () => {
    const { world, p, monsters } = setup("hunter");
    assert.equal(world.useSkill(p.id, "kenaz_rune", monsters[0]!.id), "not_unlocked");
    assert.equal(world.useSkill(p.id, "ullr_shot", monsters[0]!.id), "ok");
    assert.equal(world.useSkill(p.id, "seidr_spark", monsters[0]!.id), "not_unlocked");
  });

  it("zone autour de la cible : touche les monstres libres, pas ceux d'un autre joueur", () => {
    const { world, p, monsters } = setup("runecaster", 22);
    const other = world.addPlayer({ characterId: 2, name: "J2", data: newCharacterData("t", zone.playerSpawn, "hunter") });
    const [a, b, c] = monsters as [Monster, Monster, Monster];
    b.taggedBy = other.id;
    // Tous à moins de 1,5 tuile de `a`.
    a.pos = { x: 5.5, y: 2.5 };
    b.pos = { x: 6.5, y: 2.5 };
    c.pos = { x: 5.5, y: 3.5 };
    assert.equal(world.useSkill(p.id, "rune_storm", a.id), "ok");
    finishCast(world, p);
    const hit = new Set(world.drainEvents().filter((e) => e.kind === "damage").map((e) => e.target));
    assert.ok(hit.has(a.id) && hit.has(c.id), "la cible et le monstre libre voisin");
    assert.ok(!hit.has(b.id), "le monstre d'un autre joueur est épargné");
  });

  it("dégâts sur la durée : un coup par intervalle pendant la durée", () => {
    const { world, p, monsters } = setup("thunder", 14);
    const m = monsters[0]!;
    m.pos = { x: 3.5, y: 1.5 };
    // Assez de PV pour survivre à tout l'effet.
    m.hp = m.maxHp = 100_000;
    assert.equal(world.useSkill(p.id, "storm_sky", m.id), "ok");
    finishCast(world, p);
    world.drainEvents();
    ticks(world, TICKS_PER_EFFECT * 6 + 2);
    const dots = world.drainEvents().filter((e) => e.kind === "damage" && e.target === m.id && e.skill === "storm_sky");
    assert.equal(dots.length, 6);
    assert.equal(m.taggedBy, p.id);
  });

  it("affaiblissement : visible dans l'instantané et réduit les coups du monstre", () => {
    const { world, p, monsters } = setup("bulwark", 14);
    const m = monsters[0]!;
    m.pos = { x: 2.5, y: 1.5 };
    // Assez de PV pour survivre à tout l'effet.
    m.hp = m.maxHp = 100_000;
    assert.equal(world.useSkill(p.id, "stunning_blow", m.id), "ok");
    const snap = world.snapshot(1_000_000).find((e) => e.id === m.id)!;
    assert.equal(snap.debuffs?.length, 1);
    assert.equal(snap.debuffs![0]!.stat, "attack");
    assert.equal(snap.debuffs![0]!.until, 1_000_000 + 6000);
    // Après expiration, plus d'affaiblissement.
    ticks(world, 20 * 7);
    assert.equal(world.snapshot().find((e) => e.id === m.id)!.debuffs, undefined);
  });

  it("vol de vie partagé : Lumière de Baldr soigne la Valkyrie et les joueurs proches", () => {
    const { world, p, monsters } = setup("valkyrie", 22);
    const ally = world.addPlayer({ characterId: 2, name: "J2", data: newCharacterData("t", zone.playerSpawn, "hunter") });
    p.hp = 10;
    ally.hp = 10;
    p.lastDamagedAt = ally.lastDamagedAt = world.time + 100;
    const m = monsters[0]!;
    m.pos = { x: 3.5, y: 1.5 };
    assert.equal(world.useSkill(p.id, "baldr_light", m.id), "ok");
    finishCast(world, p);
    const heals = world.drainEvents().filter((e) => e.kind === "heal" && e.skill === "baldr_light");
    assert.deepEqual(new Set(heals.map((e) => e.target)), new Set([p.id, ally.id]));
    assert.ok(p.hp > 10 && ally.hp > 10);
  });

  it("soin sur la durée : visible dans self, soigne à chaque intervalle", () => {
    const { world, p } = setup("volva", 10);
    // Soin de Ragnarok : (niveau + INT) / 8 × facteur, nul aux tout premiers niveaux sans INT.
    assert.equal(world.raiseAttribute(p.id, "int", 20), "ok");
    const allyData = newCharacterData("t", zone.playerSpawn, "bulwark");
    levelUp(allyData, 20);
    const ally = world.addPlayer({ characterId: 2, name: "J2", data: allyData });
    ally.hp = 20;
    ally.lastDamagedAt = world.time + 100;
    assert.equal(world.useSkill(p.id, "eir_blessing", ally.id), "ok");
    finishCast(world, p);
    assert.equal(world.selfState(ally, 0).hots.length, 1);
    world.drainEvents();
    ticks(world, TICKS_PER_EFFECT * 8 + 2);
    const heals = world.drainEvents().filter((e) => e.kind === "heal" && e.target === ally.id);
    assert.equal(heals.length, 8);
    assert.equal(world.selfState(ally, 0).hots.length, 0);
  });

  it("chant de zone : renforce les joueurs proches ; changer de build vide renforts et soins", () => {
    const { world, p } = setup("volva", 8);
    const ally: Player = world.addPlayer({ characterId: 2, name: "J2", data: newCharacterData("t", zone.playerSpawn, "hunter") });
    assert.equal(world.useSkill(p.id, "battle_chant", null), "ok");
    assert.equal(ally.buffs.length, 1);
    assert.equal(world.setBuild(p.id, "valkyrie"), "ok");
    assert.equal(p.buffs.length, 0);
    assert.equal(world.selfState(p, 0).build, "valkyrie");
  });

  it("la Valkyrie en auto va au contact pour frapper", () => {
    const { world, p } = setup("valkyrie");
    world.setAutoEnabled(p.id, true);
    ticks(world, 20 * 6);
    const strikes = world.drainEvents().filter((e) => e.kind === "skill" && e.source === p.id && e.skill === "skogul_strike");
    assert.ok(strikes.length > 0, "Frappe de Skögul utilisée");
  });
});
