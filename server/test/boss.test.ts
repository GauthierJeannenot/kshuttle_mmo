/**
 * Boss de zone façon MVP (contrat 2.13) : apparition et escorte, récompense collaborative (groupe vainqueur,
 * MVP, XP au prorata des dégâts), tombe et réapparition, réglage boss de l'auto-combat, panne d'équipement.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BREAK_MS, PARTY, type ServerMessage } from "../../shared/protocol.ts";
import { MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { BOSS_CORE_CHANCE, LOOT_TABLES, MVP_LOOT_TABLES } from "../src/content/loot.ts";
import { ZONES } from "../src/content/zones.ts";
import { PartyManager } from "../src/party.ts";
import { World, type Monster, type Player } from "../src/world.ts";
import { zoneFromDef, zoneFromMap } from "../src/zone.ts";
import { jobData } from "./helpers.ts";

const MAP = [
  "##############################",
  "#P...........................#",
  "#............................#",
  "#............................#",
  "#............................#",
  "#............................#",
  "#............................#",
  "#..........................w.#",
  "##############################",
];

/** Monde d'essai avec Eldkló ; `rng` fixe les tirages (0 = tout tombe). */
function setup(rng: () => number = () => 0.5) {
  const pm = new PartyManager();
  const zone = zoneFromMap("t", "Test", MAP, { w: "moss_wight" }, {}, {}, "eldklo");
  const world = new World(zone, { rng, partyOf: (id) => pm.partyOf(id)?.members ?? null });
  const boss = world.allMonsters().find((m) => m.type.mvp)!;
  const add = (id: number, job: "guardian" | "archer" | "support" = "archer") => {
    const p = world.addPlayer({ characterId: id, name: `J${id}`, data: jobData("t", zone.playerSpawn, job) });
    p.pos = { ...boss.pos };
    return p;
  };
  const group = (leader: Player, ...members: Player[]) => {
    for (const m of members) {
      pm.invite(leader.id, m.id, 0);
      pm.answer(m.id, leader.id, true, 0);
    }
  };
  const hit = (m: Monster, p: Player, amount: number) =>
    (world as unknown as { damageMonster(m: Monster, p: Player, amount: number, skill: string): number }).damageMonster(m, p, amount, "test");
  return { world, zone, boss, add, group, hit, pm };
}

describe("boss de zone", () => {
  it("chaque zone de chasse a son boss MVP, recalé au niveau 30, avec ses serviteurs", () => {
    const expected: Record<string, [string, string]> = { jarnvidr_deep: ["eldklo", "Eddga"], hrimheidr_peaks: ["hati", "Hatii"], nidafjoll_thurs: ["brokkr", "Orc Hero"] };
    for (const [zoneId, [id, model]] of Object.entries(expected)) {
      const def = ZONES.find((z) => z.id === zoneId)!;
      assert.equal(def.boss, id);
      const t = MONSTER_TYPES_BY_ID.get(id)!;
      assert.ok(t.mvp && t.boss && !t.escort && t.level === 30 && t.model === model);
      assert.ok(!t.ai.aggressive, "passif tant qu'on ne le frappe pas");
      const escort = MONSTER_TYPES_BY_ID.get(t.escortType!)!;
      assert.ok(escort.escort && !escort.mvp && escort.xp === 0 && !escort.ai.aggressive);
      assert.ok(LOOT_TABLES[id] && MVP_LOOT_TABLES[id], `${id} : tables de butin`);
      assert.equal(LOOT_TABLES[escort.id], undefined, "un serviteur ne lâche rien");
      const z = zoneFromDef(def);
      assert.deepEqual(z.info.monsterTypes.filter((m) => m.mvp || m.id === escort.id).map((m) => m.id), [id, escort.id]);
    }
    assert.ok(LOOT_TABLES.eldklo!.some((e) => e.item === "boss_core_z1" && e.chance === BOSS_CORE_CHANCE));
  });

  it("apparition : loin de l'arrivée, avec son escorte ; état envoyé avec la zone", () => {
    const { world, zone, boss } = setup();
    assert.ok(Math.hypot(boss.pos.x - zone.playerSpawn.x, boss.pos.y - zone.playerSpawn.y) > 10);
    const escorts = world.allMonsters().filter((m) => m.escortOf === boss.id);
    assert.equal(escorts.length, 5, "Eddga appelle 5 serviteurs à l'apparition");
    assert.deepEqual(world.zoneInfo().bosses, [{ monsterType: "eldklo", alive: true, respawnMinMs: 7_200_000, respawnMaxMs: 7_800_000 }]);
    assert.deepEqual(world.drainZoneMessages().map((m) => m.t), ["boss_status"]);
    const snap = world.snapshot().find((e) => e.id === escorts[0]!.id)!;
    assert.equal(snap.escortOf, boss.id);
  });

  it("récompense collaborative : butin au groupe le plus fort, MVP à son meilleur dégât, XP au prorata", () => {
    const { world, boss, add, group, hit } = setup(() => 0);
    const [a1, a2, a3] = [add(1), add(2), add(3)];
    const [b1, b2] = [add(4), add(5)];
    const solo = add(6);
    group(a1, a2, a3);
    group(b1, b2);
    world.drainZoneMessages();
    // Groupe A : 60 % ; groupe B : 30 % mais b1 seul est le plus gros frappeur ; solo : 10 %.
    const total = boss.maxHp;
    hit(boss, a1, Math.floor(total * 0.15));
    hit(boss, a2, Math.floor(total * 0.25));
    hit(boss, a3, Math.floor(total * 0.2));
    hit(boss, b1, Math.floor(total * 0.3));
    hit(boss, solo, Math.floor(total * 0.05));
    hit(boss, solo, boss.hp);
    assert.equal(boss.hp, 0);
    assert.notEqual(boss.respawnAt, null);
    assert.equal(world.allMonsters().filter((m) => m.escortOf === boss.id).length, 0, "l'escorte disparaît avec le boss");

    const zoneMsgs = world.drainZoneMessages();
    const mvp = zoneMsgs.find((m): m is Extract<ServerMessage, { t: "mvp" }> => m.t === "mvp")!;
    assert.deepEqual(mvp, { t: "mvp", monsterType: "eldklo", party: ["J1", "J2", "J3"], mvp: "J2" });
    const status = zoneMsgs.find((m): m is Extract<ServerMessage, { t: "boss_status" }> => m.t === "boss_status")!;
    assert.equal(status.status.alive, false);
    assert.deepEqual(status.status.tomb?.party, ["J1", "J2", "J3"]);
    assert.equal(status.status.tomb?.mvp, "J2");

    const out = world.drainOutbox();
    const looters = new Set(out.filter((o) => o.msg.t === "loot").map((o) => o.to));
    assert.ok(looters.size > 0 && [...looters].every((id) => [a1.id, a2.id, a3.id].includes(id)), "butin au seul groupe vainqueur");
    const rewards = out.filter((o) => o.msg.t === "mvp_reward");
    assert.equal(rewards.length, 1);
    assert.equal(rewards[0]!.to, a2.id);

    // XP : chaque groupe selon sa part des dégâts ; b2 (proche, vivant) partage celle de son groupe.
    const t = MONSTER_TYPES_BY_ID.get("eldklo")!;
    const xpOf = (p: Player) => p.data.xp + (p.data.level > 1 ? 1 : 0);
    for (const p of [a1, a3, b1, b2, solo]) assert.ok(xpOf(p) > 0 || p.data.level > 1, `${p.name} gagne de l'XP`);
    assert.ok(PARTY.xpBonusPerMember > 0 && t.mvpXp > 0);
    // Victoire comptée pour tous ceux qui partagent l'XP.
    for (const p of [a1, a2, a3, b1, b2, solo]) assert.equal(p.data.hunts.eldklo?.kills, 1, p.name);
  });

  it("serviteur vaincu : rien à gagner, il disparaît ; le boss en rappelle", () => {
    const { world, boss, add, hit } = setup(() => 0);
    const p = add(1);
    const escort = world.allMonsters().find((m) => m.escortOf === boss.id)!;
    world.drainOutbox();
    hit(escort, p, escort.hp);
    assert.equal(world.getMonster(escort.id), undefined);
    assert.equal(p.data.xp, 0);
    assert.equal(p.data.hunts[escort.type.id], undefined);
    assert.equal(world.drainOutbox().length, 0);
    // Frappé, le boss passe en combat : il réclame son escorte (moins de 3 serviteurs, appel jusqu'à 8).
    for (const o of world.allMonsters().filter((m) => m.escortOf === boss.id)) hit(o, p, o.hp);
    hit(boss, p, 1);
    for (let i = 0; i < 40 && world.allMonsters().filter((m) => m.escortOf === boss.id).length === 0; i++) world.step();
    assert.ok(world.allMonsters().some((m) => m.escortOf === boss.id), "nouveaux serviteurs");
  });

  it("réapparition entre le délai minimal et maximal, ailleurs, avec un nouvel état", () => {
    const { world, boss, add, hit } = setup(() => 0.5);
    const p = add(1);
    hit(boss, p, boss.hp);
    world.drainZoneMessages();
    const min = boss.type.respawnDelay;
    assert.ok(boss.respawnAt! >= world.time + min && boss.respawnAt! <= world.time + min + boss.type.respawnSpread);
    world.time = boss.respawnAt! - 0.01;
    world.step();
    world.step();
    assert.equal(boss.respawnAt, null);
    assert.equal(boss.hp, boss.maxHp);
    const st = world.drainZoneMessages().find((m) => m.t === "boss_status") as Extract<ServerMessage, { t: "boss_status" }>;
    assert.deepEqual(st.status, { monsterType: "eldklo", alive: true, respawnMinMs: 7_200_000, respawnMaxMs: 7_800_000 });
  });

  it("auto-combat : évite boss et serviteurs par défaut ; « focus » ne vise que le boss à portée", () => {
    const { world, boss, add } = setup();
    const p = add(1);
    world.setAutoEnabled(p.id, true);
    assert.equal(p.data.autoCombat.config.bosses, "avoid");
    const t = world.chooseTarget(p);
    assert.ok(!t || (!t.type.mvp && !t.type.escort), "évite le boss");
    world.setAutoConfig(p.id, { ...p.data.autoCombat.config, bosses: "focus" });
    assert.equal(world.chooseTarget(p)?.id, boss.id);
    // Hors de portée (au-delà de BOSS_FOCUS_RANGE) : chasse normale, sans boss ni serviteurs.
    p.pos = { x: 1.5, y: 1.5 };
    boss.pos = { x: 28.5, y: 6.5 };
    const far = world.chooseTarget(p);
    assert.ok(!far || (!far.type.mvp && !far.type.escort));
  });

  it("panne d'équipement : l'arme ne compte plus pendant BREAK_MS, puis revient seule", () => {
    const { world, add } = setup();
    const p = add(1, "guardian");
    const before = p.stats.derived.weaponAtk;
    (world as unknown as { breakEquipment(p: Player, slot: "weapon"): void }).breakEquipment(p, "weapon");
    assert.ok(p.stats.derived.weaponAtk < before);
    const self = world.selfState(p, 1_000_000);
    assert.equal(self.broken?.[0]?.slot, "weapon");
    for (let i = 0; i < (BREAK_MS / 1000) * 20 + 2; i++) world.step();
    assert.equal(p.broken.size, 0);
    assert.equal(p.stats.derived.weaponAtk, before);
    assert.equal(world.selfState(p, 1_000_000).broken, undefined);
  });

  it("focus : légitime défense contre un monstre ordinaire qui attaque, puis retour au boss", () => {
    const { world, boss, add } = setup();
    const p = add(1);
    world.setAutoConfig(p.id, { ...p.data.autoCombat.config, bosses: "focus" });
    const wight = world.allMonsters().find((m) => m.type.id === "moss_wight")!;
    wight.pos = { x: p.pos.x + 1, y: p.pos.y };
    wight.aggroTarget = p.id;
    assert.equal(world.chooseTarget(p)?.id, wight.id);
    wight.aggroTarget = null;
    assert.equal(world.chooseTarget(p)?.id, boss.id);
  });
});
