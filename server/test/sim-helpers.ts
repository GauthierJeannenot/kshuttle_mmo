/**
 * Outils de simulation hors réseau : un joueur en auto-combat qui adapte ses cibles
 * à son niveau, comme le ferait un joueur réel (la sélection de monstres change souvent).
 */

import type { Build, ItemDefId, ItemInstance, MonsterTypeId, StatName, ZoneId } from "../../shared/protocol.ts";
import { addXp, createItem, newCharacterData } from "../src/character.ts";
import { xpToNext } from "../src/content/progression.ts";
import { ZONES } from "../src/content/zones.ts";
import { World } from "../src/world.ts";
import { zoneFromDef } from "../src/zone.ts";

/** Cibles choisies selon le niveau (et donc la zone). */
export function targetsForLevel(level: number): MonsterTypeId[] {
  if (level >= 27) return ["abyss_wyrmling"];
  if (level >= 24) return ["cave_troll"];
  if (level >= 20) return ["fallen_dvergr"];
  if (level >= 17) return ["hrimkind"];
  if (level >= 14) return ["cairn_haugbui"];
  if (level >= 10) return ["myrljos"];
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

export interface BotOptions {
  /** Zone de chasse (Járnviðr par défaut). */
  zone?: ZoneId;
  /** Niveau de départ (1 par défaut), points déjà répartis dans la statistique principale. */
  startLevel?: number;
  /** Équipement de départ (communs, bonus minimal). */
  gear?: ItemDefId[];
  /** La simulation s'arrête à ce niveau. */
  stopAtLevel?: number;
  seed?: number;
}

/** Statistique principale d'un rôle (où vont les points). */
export function mainStat(build: Build): StatName {
  return build === "runecaster" || build === "volva" ? "power" : "attack";
}

/** Valeur grossière d'un objet pour le bot : somme des statistiques, PV comptés pour 1/6. */
function itemScore(item: ItemInstance | undefined): number {
  if (!item?.stats) return 0;
  return Object.entries(item.stats).reduce((s, [k, v]) => s + (k === "maxHp" ? (v ?? 0) / 6 : (v ?? 0)), 0);
}

/** Simule un joueur seul en auto-combat pendant `minutes` minutes de jeu. */
export function runBot(role: Build, minutes: number, seedOrOptions: number | BotOptions = 1): BotRun {
  const opts: BotOptions = typeof seedOrOptions === "number" ? { seed: seedOrOptions } : seedOrOptions;
  let s = opts.seed ?? 1;
  const rng = () => {
    // Générateur congruentiel simple et déterministe.
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const zone = zoneFromDef(ZONES.find((z) => z.id === (opts.zone ?? "jarnvidr"))!);
  const world = new World(zone, { rng });
  const data = newCharacterData(zone.info.id, zone.playerSpawn, role);
  const startLevel = opts.startLevel ?? 1;
  while (data.level < startLevel) addXp(data, xpToNext(data.level) - data.xp);
  data.xp = 0;
  data.hp = Number.MAX_SAFE_INTEGER; // ramené aux PV max par addPlayer
  for (const def of opts.gear ?? []) {
    const item = createItem(def, { rarity: "common", rng: () => 0 });
    if (item.slot) data.equipment[item.slot] = item;
  }
  const p = world.addPlayer({ characterId: 1, name: "Bot", data });
  world.setAutoEnabled(p.id, true);
  let currentTargets = "";
  const stopAt = opts.stopAtLevel ?? 10;
  const run: BotRun = { levelTimes: new Map(), deaths: 0, kills: 0, loot: 0, finalLevel: startLevel };
  const ticks = minutes * 60 * 20;
  for (let i = 0; i < ticks; i++) {
    const t = targetsForLevel(p.data.level);
    if (t.join() !== currentTargets) {
      currentTargets = t.join();
      world.setAutoConfig(p.id, { skillOrder: [], targets: t, potionBelowPct: null });
    }
    // Répartition simple des points : tout dans la statistique principale du rôle.
    if (p.data.unspentPoints > 0) world.assignPoints(p.id, mainStat(role), p.data.unspentPoints);
    world.step();
    for (const ev of world.drainEvents()) {
      if (ev.kind === "level_up") run.levelTimes.set(ev.level, world.time);
      if (ev.kind === "death" && ev.target === p.id) run.deaths++;
      if (ev.kind === "death" && ev.target !== p.id) run.kills++;
    }
    for (const o of world.drainOutbox()) run.loot += o.msg.items.length;
    // Équipe tout objet trouvé qui vaut mieux que l'objet porté (simplification).
    for (const item of [...p.data.inventory]) {
      if (item.kind === "equipment" && item.slot && itemScore(item) > itemScore(p.data.equipment[item.slot])) world.equipItem(p.id, item.uid);
    }
    if (p.data.level >= stopAt && run.levelTimes.has(stopAt)) break;
  }
  run.finalLevel = p.data.level;
  return run;
}
