/**
 * Quêtes journalières automatisées (contrat 2.6) : prise chez Sigrún, trajet entre zones,
 * chasse, retour et rendu, reprise en main par une action active.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NPC, SERVER_TICK_HZ } from "../../shared/protocol.ts";
import { createItem, newCharacterData, type CharacterData } from "../src/character.ts";
import { botAllocate } from "./sim-helpers.ts";
import { ZONES } from "../src/content/zones.ts";
import { currentQuest, questTarget } from "../src/quests.ts";
import { parseClientMessage } from "../src/validate.ts";
import { World, type Player } from "../src/world.ts";
import { gateToward, monsterZone, zoneFromDef } from "../src/zone.ts";

/** 16/12/2026, 18 h 00 à Paris. */
const NOW = Date.UTC(2026, 11, 16, 17, 0, 0);

/** Petit monde multi-zones : chaque zone avance d'un pas, puis les passages de porte sont appliqués. */
class MultiWorld {
  readonly worlds = new Map<string, World>();
  constructor() {
    let seed = 7;
    const rng = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (const def of ZONES) this.worlds.set(def.id, new World(zoneFromDef(def), { rng, now: () => NOW }));
  }
  world(id: string): World {
    return this.worlds.get(id)!;
  }
  /** Où se trouve chaque personnage suivi (identifiant d'entité courant). */
  private readonly where = new Map<number, { world: World; id: string }>();
  add(zone: string, characterId: number, data: CharacterData): Player {
    const world = this.world(zone);
    const p = world.addPlayer({ characterId, name: `J${characterId}`, data });
    this.where.set(characterId, { world, id: p.id });
    return p;
  }
  /** Le joueur du personnage `characterId`, où qu'il soit. */
  find(characterId: number): { world: World; p: Player } {
    const w = this.where.get(characterId)!;
    return { world: w.world, p: w.world.getPlayer(w.id)! };
  }
  step(): void {
    for (const w of this.worlds.values()) {
      w.step();
      w.drainEvents();
      w.drainOutbox();
    }
    for (const from of this.worlds.values()) {
      for (const t of from.drainTransfers()) {
        const old = from.getPlayer(t.playerId)!;
        const to = this.world(t.gate.to);
        const arrival = to.zone.gates.find((g) => g.id === t.gate.arrival)!;
        const data = from.syncData(old);
        from.removePlayer(old.id);
        data.zone = to.zone.info.id;
        data.pos = { ...arrival.landing };
        const np = to.addPlayer({ characterId: old.characterId, name: old.name, data });
        this.where.set(old.characterId, { world: to, id: np.id });
      }
    }
  }
}

function strongStriker(): CharacterData {
  const data = newCharacterData("town", zoneFromDef(ZONES.find((z) => z.id === "town")!).playerSpawn, "hunter");
  data.level = 5;
  botAllocate(data);
  data.equipment.weapon = createItem("ash_blade");
  return data;
}

function nearSigrun(world: World): { x: number; y: number } {
  const giver = world.zone.npcs.find((n) => n.role === "quests")!;
  return { x: giver.pos.x + 1, y: giver.pos.y };
}

describe("itinéraire entre zones", () => {
  it("gateToward prend la porte la plus directe ; monsterZone trouve la zone d'un monstre", () => {
    const town = zoneFromDef(ZONES.find((z) => z.id === "town")!);
    const toHrim = town.gates.find((g) => g.id === gateToward("town", "hrimheidr"));
    assert.equal(toHrim?.to, "hrimheidr");
    const back = zoneFromDef(ZONES.find((z) => z.id === "nidafjoll")!).gates.find((g) => g.id === gateToward("nidafjoll", "town"));
    assert.equal(back?.to, "jarnvidr_deep", "Éboulis → Bois chantant → Prés → Lisière → Askheimr");
    assert.equal(gateToward("town", "town"), null);
    assert.equal(gateToward("town", "nulle_part"), null);
    assert.equal(monsterZone("moss_wight"), "jarnvidr");
    assert.equal(monsterZone("cave_troll"), "nidafjoll");
  });
});

describe("prise des quêtes et automatisation", () => {
  it("prendre chez Sigrún : trop loin refusé ; ensuite l'automatisation démarre, une action active la coupe", () => {
    const mw = new MultiWorld();
    const town = mw.world("town");
    const p = mw.add("town", 1, strongStriker());
    assert.ok(!p.data.quests.taken);
    assert.equal(town.setQuestAuto(p.id, true), "quests_not_taken");
    p.pos = { x: 2.5, y: 2.5 };
    assert.equal(town.takeQuests(p.id), "too_far");
    p.pos = nearSigrun(town);
    assert.equal(town.takeQuests(p.id), "ok");
    assert.ok(p.data.quests.taken && p.data.quests.auto);
    const self = town.selfState(p, NOW);
    assert.ok(self.questsTaken && self.questAuto);

    // Déplacement manuel : on reprend la main.
    assert.equal(town.moveTo(p.id, { x: p.pos.x + 2, y: p.pos.y }), "ok");
    assert.ok(!p.data.quests.auto);
    assert.equal(town.setQuestAuto(p.id, true), "ok");
    assert.ok(p.data.quests.auto);
    // Activer l'auto-combat classique aussi.
    town.setAutoEnabled(p.id, true);
    assert.ok(!p.data.quests.auto);
    assert.equal(town.setQuestAuto(p.id, true), "ok");
    assert.equal(town.setQuestAuto(p.id, false), "ok");
    assert.ok(!p.data.quests.auto);
  });

  it("de bout en bout : zone du monstre, chasse, retour en ville, rendu ; du plus faible au plus fort, arrêt une fois tout rendu", () => {
    const mw = new MultiWorld();
    const town = mw.world("town");
    const p0 = mw.add("town", 1, strongStriker());
    // Il ne reste que 2 victoires par quête : le test reste court.
    for (const q of p0.data.quests.list) q.kills = questTarget(q.monsterType, q.level) - 2;
    p0.pos = nearSigrun(town);
    assert.equal(town.takeQuests(p0.id), "ok");
    const order = [...p0.data.quests.list].map((q) => q.monsterType);
    const expectedFirst = currentQuest(p0.data)!.monsterType;

    const claimedOrder: string[] = [];
    const zonesSeen = new Set<string>();
    let i = 0;
    for (; i < 20 * 60 * 15; i++) {
      mw.step();
      const { world, p } = mw.find(1);
      zonesSeen.add(world.zone.info.id);
      for (const q of p.data.quests.list) if (q.claimed && !claimedOrder.includes(q.monsterType)) claimedOrder.push(q.monsterType);
      if (!p.data.quests.auto) break;
    }
    const { world, p } = mw.find(1);
    assert.equal(claimedOrder.length, order.length, `rendues : ${claimedOrder.join(", ")}`);
    assert.equal(claimedOrder[0], expectedFirst);
    assert.ok(p.data.quests.list.every((q) => q.claimed));
    assert.ok(!p.data.quests.auto, "arrêt une fois tout rendu");
    assert.equal(world.zone.info.id, "town");
    const giver = world.zone.npcs.find((n) => n.role === "quests")!;
    assert.ok(Math.hypot(p.pos.x - giver.pos.x, p.pos.y - giver.pos.y) <= NPC.range);
    assert.ok(zonesSeen.has("jarnvidr"));
    assert.ok(p.data.currency > 0);
  });
});

describe("journal de diagnostic", () => {
  it("journalise la prise, chaque arrêt avec sa raison, chaque reprise et un blocage", () => {
    const logs: string[] = [];
    const town = new World(zoneFromDef(ZONES.find((z) => z.id === "town")!), { now: () => NOW, spawnMonsters: false, log: (m) => logs.push(m) });
    const p = town.addPlayer({ characterId: 1, name: "Ylva", data: strongStriker() });
    p.pos = nearSigrun(town);
    assert.equal(town.takeQuests(p.id), "ok");

    // Pas au clavier : arrêt journalisé avec sa raison.
    town.queueMove(p.id, 1, { x: 1, y: 0 });
    town.step();
    assert.ok(!p.data.quests.auto);
    assert.ok(logs.some((l) => l.includes("arrêt pour Ylva") && l.includes("déplacement clavier")), logs.join("\n"));

    // Reprise refusée puis acceptée : les deux sont journalisées.
    p.respawnAt = town.time + 1000;
    assert.equal(town.setQuestAuto(p.id, true), "dead");
    assert.ok(logs.some((l) => l.includes("reprise demandée") && l.endsWith("→ dead")));
    p.respawnAt = null;
    assert.equal(town.setQuestAuto(p.id, true), "ok");
    assert.ok(logs.some((l) => l.includes("reprise demandée") && l.includes("déjà active : false") && l.endsWith("→ ok")));

    // Active mais immobile (ici : mort qui dure) : un seul message de blocage.
    p.respawnAt = town.time + 1000;
    for (let i = 0; i < 40 * SERVER_TICK_HZ; i++) town.step();
    const stalls = logs.filter((l) => l.includes("bloquée depuis"));
    assert.equal(stalls.length, 1, logs.join("\n"));
    assert.ok(stalls[0]!.includes("mort=true"));
  });
});

describe("validation 2.6", () => {
  it("quest_take et quest_auto", () => {
    assert.ok(parseClientMessage(JSON.stringify({ t: "quest_take" })).ok);
    assert.ok(parseClientMessage(JSON.stringify({ t: "quest_auto", enabled: true })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "quest_auto" })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "quest_auto", enabled: 1 })).ok);
    assert.ok(!parseClientMessage(JSON.stringify({ t: "quest_take", x: 1 })).ok);
  });
});
