/**
 * Contrat 2.4 : ville (portes dédiées, PNJ), coffre et quêtes journalières.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DAILY_QUESTS, NPC } from "../../shared/protocol.ts";
import { createItem, depositItem, newCharacterData, withdrawItem } from "../src/character.ts";
import { config } from "../src/config.ts";
import { MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { ZONES } from "../src/content/zones.ts";
import { QUEST_TABLE } from "../src/content/quest-kills.ts";
import { advanceQuests, commonMaterial, QUEST_DEFAULT_KILLS, questTarget, ensureQuests, nextQuestReset, parseQuests, questDay, questMonsterTypes } from "../src/quests.ts";
import { parseClientMessage } from "../src/validate.ts";
import { World } from "../src/world.ts";
import { zoneFromDef } from "../src/zone.ts";

const town = zoneFromDef(ZONES.find((z) => z.id === "town")!);
/** 16/12/2026, 18 h 00 à Paris (UTC+1). */
const NOW = Date.UTC(2026, 11, 16, 17, 0, 0);

function setup(options: { level?: number; now?: () => number } = {}) {
  const world = new World(town, { rng: () => 0.1, now: options.now ?? (() => NOW) });
  const data = newCharacterData("town", town.playerSpawn, "hunter");
  data.level = options.level ?? 1;
  const p = world.addPlayer({ characterId: 1, name: "J1", data });
  return { world, p };
}

function npcPos(role: "storage" | "quests") {
  return town.npcs.find((n) => n.role === role)!.pos;
}

describe("ville Askheimr", () => {
  it("zone sûre avec un gardien du coffre et un donneur de quêtes ; portes de type gate", () => {
    assert.equal(town.monsterSpawns.length, 0);
    assert.deepEqual(town.npcs.map((n) => n.role).sort(), ["quests", "storage"]);
    const { world } = setup();
    const snap = world.snapshot();
    const gates = snap.filter((e) => e.kind === "gate");
    assert.deepEqual(gates.map((g) => g.gateTo).sort(), ["hrimheidr", "hrimheidr_peaks", "jarnvidr", "sewers_1"]);
    const npcs = snap.filter((e) => e.kind === "npc");
    assert.equal(npcs.length, 2);
    assert.ok(npcs.every((n) => n.npcRole && n.gateTo === undefined));
  });
});

describe("coffre", () => {
  it("dépôt partiel d'une pile, fusion, reprise ; un objet inconnu est refusé", () => {
    const c = newCharacterData("town", town.playerSpawn, "hunter");
    const tusks = createItem("rime_tusk", { quantity: 10 });
    c.inventory.push(tusks);
    assert.equal(depositItem(c, tusks.uid, 4), "ok");
    assert.equal(c.inventory[0]!.quantity, 6);
    assert.equal(c.storage[0]!.quantity, 4);
    assert.notEqual(c.storage[0]!.uid, tusks.uid);
    assert.equal(depositItem(c, tusks.uid, 6), "ok");
    assert.equal(c.inventory.length, 0);
    assert.equal(c.storage.length, 1);
    assert.equal(c.storage[0]!.quantity, 10);
    assert.equal(depositItem(c, "inconnu", 1), "invalid_item");
    assert.equal(withdrawItem(c, c.storage[0]!.uid, 11), "invalid_item");
    assert.equal(withdrawItem(c, c.storage[0]!.uid, 10), "ok");
    assert.equal(c.inventory[0]!.quantity, 10);
    assert.equal(c.storage.length, 0);
  });

  it("coffre plein : storage_full ; inventaire plein : inventory_full", () => {
    const c = newCharacterData("town", town.playerSpawn, "hunter");
    for (let i = 0; i < config.player.storageSlots; i++) c.storage.push(createItem("moss_hood"));
    const hood = createItem("moss_hood");
    c.inventory.push(hood);
    assert.equal(depositItem(c, hood.uid, 1), "storage_full");
    for (let i = 0; i < config.player.inventorySlots - 1; i++) c.inventory.push(createItem("moss_hood"));
    assert.equal(withdrawItem(c, c.storage[0]!.uid, 1), "inventory_full");
  });

  it("seulement près du gardien (too_far sinon), et marque inventaire et coffre à renvoyer", () => {
    const { world, p } = setup();
    const item = createItem("rime_tusk", { quantity: 3 });
    p.data.inventory.push(item);
    p.pos = { ...town.playerSpawn };
    assert.ok(Math.hypot(p.pos.x - npcPos("storage").x, p.pos.y - npcPos("storage").y) > NPC.range);
    assert.equal(world.storageTransfer(p.id, "deposit", item.uid, 3), "too_far");
    p.pos = { x: npcPos("storage").x + 1, y: npcPos("storage").y };
    assert.equal(world.storageTransfer(p.id, "deposit", item.uid, 3), "ok");
    assert.ok(p.inventoryDirty && p.storageDirty);
    assert.equal(p.data.storage.length, 1);
  });
});

describe("quêtes journalières", () => {
  it("jour et remise à zéro à minuit, heure de Paris (hiver et été)", () => {
    assert.equal(questDay(NOW), "2026-12-16");
    assert.equal(questDay(Date.UTC(2026, 11, 16, 23, 30)), "2026-12-17");
    assert.equal(nextQuestReset(NOW), Date.UTC(2026, 11, 16, 23, 0));
    // Été (UTC+2) : minuit à Paris = 22 h UTC.
    assert.equal(nextQuestReset(Date.UTC(2026, 6, 1, 12, 0)), Date.UTC(2026, 6, 1, 22, 0));
    // Nuit du passage à l'heure d'été (29/03/2026) : minuit suivant à 22 h UTC.
    assert.equal(nextQuestReset(Date.UTC(2026, 2, 29, 12, 0)), Date.UTC(2026, 2, 29, 22, 0));
  });

  it("les types de monstres au niveau le plus proche, faisables seul ; chacun a un matériau commun", () => {
    // Fiches de Ragnarok, joueur avec sa seule arme de départ : au niveau 1, le Grisgivre (7) est hors de portée
    // seul pour l'une des classes, il ne reste qu'une quête (pas allongée).
    assert.deepEqual(questMonsterTypes(1), ["moss_wight"]);
    // Quêtes faciles pour les 6 classes (au plus une mort en 10 min, 18/12/2026) : le loup de fer attend le niveau 10.
    assert.deepEqual(questMonsterTypes(6), ["moss_wight"]);
    assert.deepEqual(questMonsterTypes(15), ["rime_boar", "iron_wolf", "myrljos"]);
    // Les monstres des Monts sombres tuent encore le voleur, le mage ou l'acolyte seuls : quêtes de la Lande au 30.
    assert.deepEqual(questMonsterTypes(30), ["iron_wolf", "myrljos", "cairn_haugbui"]);
    // Boss et serviteurs (contrat 2.13) n'entrent jamais dans les quêtes.
    for (const [id, t] of MONSTER_TYPES_BY_ID) if (!t.mvp && !t.escort) assert.ok(commonMaterial(id));
  });

  it("victoires demandées calibrées pour environ 10 min par quête, à tous les niveaux", () => {
    for (let level = 1; level <= 30; level++) {
      const types = questMonsterTypes(level);
      assert.ok(types.length >= 1 && types.length <= DAILY_QUESTS.perDay, `niveau ${level}`);
      for (const t of types) assert.ok(QUEST_TABLE[level]!.some(([x]) => x === t), `niveau ${level} : ${t} hors table`);
    }
    // Un monstre facile demande beaucoup plus de victoires qu'un monstre plus fort.
    assert.ok(questTarget("iron_wolf", 15) > questTarget("cairn_haugbui", 15));
    // Plus de quête unique triplée : au niveau 1, une centaine de vættelins (environ 10 min), pas 700.
    assert.ok(questTarget("moss_wight", 1) <= 150, `niveau 1 : ${questTarget("moss_wight", 1)}`);
    assert.equal(questTarget("cave_troll", 1), QUEST_DEFAULT_KILLS);
  });

  it("données d'office une fois par jour ; seules les victoires du bon type comptent, jusqu'à la cible", () => {
    const c = newCharacterData("town", town.playerSpawn, "hunter");
    c.level = 5;
    assert.ok(ensureQuests(c, NOW));
    assert.equal(c.quests.list.length, questMonsterTypes(5).length);
    const target = questTarget("moss_wight", 5);
    assert.ok(!ensureQuests(c, NOW + 1000));
    // Tant que les quêtes ne sont pas prises chez Sigrún, rien ne compte.
    assert.ok(!c.quests.taken);
    assert.ok(!advanceQuests(c, "moss_wight"));
    assert.equal(c.quests.list[0]!.kills, 0);
    c.quests.taken = true;
    assert.ok(!advanceQuests(c, "cave_troll"));
    for (let i = 0; i < target + 10; i++) advanceQuests(c, "moss_wight");
    assert.equal(c.quests.list[0]!.kills, target);
    // Lendemain : nouvelles quêtes.
    assert.ok(ensureQuests(c, NOW + 24 * 3600_000));
    assert.equal(c.quests.list[0]!.kills, 0);
    assert.ok(!c.quests.taken && !c.quests.auto);
    assert.deepEqual(parseQuests(JSON.parse(JSON.stringify(c.quests))), c.quests);
    assert.deepEqual(parseQuests({ day: "x", list: [{ id: "a", monsterType: "disparu", kills: 1, claimed: false, level: 1 }] }), { day: "x", list: [], taken: true, auto: false });
  });

  it("rendre une quête : près du donneur, finie, une seule fois ; monnaie, XP et matériau", () => {
    const { world, p } = setup({ level: 4 });
    const self = world.selfState(p, NOW);
    assert.equal(self.quests.length, questMonsterTypes(4).length);
    assert.equal(self.questsResetAt, Date.UTC(2026, 11, 16, 23, 0));
    const q = self.quests[0]!;
    assert.equal(q.reward.currency, 60);
    assert.equal(q.reward.xp, 10 * MONSTER_TYPES_BY_ID.get(q.monsterType)!.xp);
    assert.equal(q.reward.item.quantity, 3);

    p.pos = { x: npcPos("quests").x + 1, y: npcPos("quests").y };
    assert.equal(world.claimQuest(p.id, q.id), "quest_not_done");
    assert.equal(q.target, questTarget(q.monsterType, 4));
    p.data.quests.list[0]!.kills = q.target;
    p.pos = { x: 2.5, y: 2.5 };
    assert.equal(world.claimQuest(p.id, q.id), "too_far");
    p.pos = { x: npcPos("quests").x + 1, y: npcPos("quests").y };
    const xpBefore = p.data.xp + p.data.level * 1e6;
    assert.equal(world.claimQuest(p.id, q.id), "ok");
    assert.equal(p.data.currency, 60);
    assert.ok(p.data.xp + p.data.level * 1e6 > xpBefore);
    assert.equal(p.data.inventory.find((i) => i.def === q.reward.item.item)!.quantity, 3);
    const out = world.drainOutbox().find((o) => o.msg.t === "quest_reward");
    assert.ok(out && out.msg.t === "quest_reward" && out.msg.currency === 60 && out.msg.items.length === 1);
    assert.equal(world.claimQuest(p.id, q.id), "quest_not_done");
    assert.ok(world.selfState(p, NOW).quests[0]!.claimed);
  });
});

describe("validation 2.4", () => {
  it("storage_deposit, storage_withdraw, quest_claim", () => {
    assert.ok(parseClientMessage(JSON.stringify({ t: "storage_deposit", item: "u1", quantity: 3 })).ok);
    assert.ok(parseClientMessage(JSON.stringify({ t: "storage_withdraw", item: "u1", quantity: 1 })).ok);
    assert.ok(parseClientMessage(JSON.stringify({ t: "quest_claim", quest: "2026-12-16-1" })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "storage_deposit", item: "u1", quantity: 0 })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "storage_withdraw", item: "u1" })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "quest_claim", quest: "" })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "quest_claim", quest: "q", extra: 1 })).ok);
  });
});
