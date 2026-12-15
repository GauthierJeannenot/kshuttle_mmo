/**
 * Outils de simulation hors réseau : un joueur en auto-combat qui adapte ses cibles
 * à son niveau, comme le ferait un joueur réel (la sélection de monstres change souvent).
 */

import type { MonsterTypeId, Role } from "../../shared/protocol.ts";
import { newCharacterData } from "../src/character.ts";
import { World } from "../src/world.ts";
import { createDefaultZone } from "../src/zone.ts";

/** Cibles choisies selon le niveau. */
export function targetsForLevel(level: number): MonsterTypeId[] {
  if (level >= 7) return ["iron_wolf"];
  if (level >= 4) return ["rime_boar"];
  return ["moss_wight"];
}

export interface BotRun {
  levelTimes: Map<number, number>;
  deaths: number;
  kills: number;
  loot: number;
  finalLevel: number;
}

/** Simule un joueur seul en auto-combat pendant `minutes` minutes de jeu. */
export function runBot(role: Role, minutes: number, seed = 1): BotRun {
  let s = seed;
  const rng = () => {
    // Générateur congruentiel simple et déterministe.
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const zone = createDefaultZone();
  const world = new World(zone, { rng });
  const p = world.addPlayer({ characterId: 1, name: "Bot", data: newCharacterData(zone.info.id, zone.playerSpawn, role) });
  world.setAutoEnabled(p.id, true);
  let currentTargets = "";
  const run: BotRun = { levelTimes: new Map(), deaths: 0, kills: 0, loot: 0, finalLevel: 1 };
  const ticks = minutes * 60 * 20;
  for (let i = 0; i < ticks; i++) {
    const t = targetsForLevel(p.data.level);
    if (t.join() !== currentTargets) {
      currentTargets = t.join();
      world.setAutoConfig(p.id, { skillOrder: [], targets: t, potionBelowPct: null });
    }
    // Répartition simple des points : tout dans la statistique principale du rôle.
    if (p.data.unspentPoints > 0) world.assignPoints(p.id, role === "support" ? "power" : "attack", p.data.unspentPoints);
    world.step();
    for (const ev of world.drainEvents()) {
      if (ev.kind === "level_up") run.levelTimes.set(ev.level, world.time);
      if (ev.kind === "death" && ev.target === p.id) run.deaths++;
      if (ev.kind === "death" && ev.target !== p.id) run.kills++;
    }
    for (const o of world.drainOutbox()) run.loot += o.msg.items.length;
    // Équipe tout objet trouvé qui améliore la statistique principale (simplification).
    for (const item of [...p.data.inventory]) {
      if (item.kind === "equipment" && item.slot && !p.data.equipment[item.slot]) world.equipItem(p.id, item.uid);
    }
    if (p.data.level >= 10 && run.levelTimes.has(10)) break;
  }
  run.finalLevel = p.data.level;
  return run;
}
