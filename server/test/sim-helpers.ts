/**
 * Outils de simulation hors réseau : un joueur en auto-combat qui adapte ses cibles
 * à son niveau, comme le ferait un joueur réel (la sélection de monstres change souvent).
 */

import { ATTRIBUTE_MAX, ATTRIBUTES, attributeCost, type Attribute, type Build, type ItemDefId, type ItemInstance, type MonsterTypeId, type ZoneId } from "../../shared/protocol.ts";
import { addXp, createItem, equip, newCharacterData, unspent, type CharacterData } from "../src/character.ts";
import { TIER1_GEAR } from "../scripts/balance-gear.ts";
import { equipmentDef } from "../src/content/items.ts";
import { equipState, rebuild, refineTable } from "../src/equipment.ts";
import { xpToNext } from "../src/content/progression.ts";
import { MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { ZONES } from "../src/content/zones.ts";
import { World } from "../src/world.ts";
import { zoneFromDef } from "../src/zone.ts";

/**
 * Cibles choisies comme un joueur de Ragnarok : les monstres de la zone dont le niveau ne dépasse pas
 * le sien ; à l'entrée d'une zone (tous plus forts que lui), le plus faible d'entre eux.
 */
export function targetsForLevel(level: number, zone: ZoneId = "jarnvidr"): MonsterTypeId[] {
  const def = ZONES.find((z) => z.id === zone)!;
  const types = [...new Set(Object.values(def.spawns))].map((id) => MONSTER_TYPES_BY_ID.get(id)!);
  const within = types.filter((t) => t.level <= level).map((t) => t.id);
  if (within.length > 0) return within;
  return [types.reduce((a, b) => (b.level < a.level ? b : a)).id];
}

/** Potions emportées par le bot (stock large, achetées en ville par un vrai joueur) et seuil de la potion automatique. */
const BOT_POTIONS: ItemDefId[] = ["mead_sip", "mead_horn", "heidrun_mead"];
const BOT_POTION_BELOW_PCT = 40;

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

/**
 * Répartition visée par build, façon joueurs de Ragnarok (poids relatifs des attributs) :
 * le bot monte toujours l'attribut le plus en retard sur ces proportions.
 */
export const BOT_BUILDS: Record<Build, Partial<Record<Attribute, number>>> = {
  bulwark: { vit: 3, str: 2, dex: 1 },
  thunder: { str: 3, vit: 2, dex: 1 },
  hunter: { dex: 3, agi: 2, luk: 1 },
  runecaster: { int: 3, dex: 2, vit: 2 },
  volva: { int: 3, vit: 2, dex: 1 },
  valkyrie: { str: 2, vit: 2, int: 1, dex: 1 },
};

/** Dépense les points du build actif selon `BOT_BUILDS`, un cran à la fois. Renvoie les crans montés par attribut. */
export function botAllocate(data: CharacterData): Partial<Record<Attribute, number>> {
  const weights = BOT_BUILDS[data.build];
  const raised: Partial<Record<Attribute, number>> = {};
  for (;;) {
    let best: Attribute | null = null;
    let bestRatio = Infinity;
    for (const a of ATTRIBUTES) {
      const w = weights[a] ?? 0;
      if (w <= 0 || data.attributes[a] >= ATTRIBUTE_MAX) continue;
      const ratio = data.attributes[a] / w;
      if (ratio < bestRatio) {
        best = a;
        bestRatio = ratio;
      }
    }
    if (!best || attributeCost(data.attributes[best]) > unspent(data)) return raised;
    data.attributes[best]++;
    raised[best] = (raised[best] ?? 0) + 1;
  }
}

/** Valeur grossière d'un objet pour le bot : somme des statistiques, PV comptés pour 1/6. */
function itemScore(item: ItemInstance | undefined): number {
  const total = item?.equip?.total;
  if (!total) return 0;
  return Object.entries(total).reduce((s, [k, v]) => s + (k === "maxHp" ? (v ?? 0) / 6 : (v ?? 0)), 0);
}

/**
 * Équipe une liste d'objets neufs, raffinés jusqu'à leur palier sûr comme le ferait tout joueur
 * (réussite garantie, seul le métal coûte) ; ceux que le build ne peut pas porter sont ignorés.
 */
export function equipGear(data: CharacterData, gear: readonly ItemDefId[]): void {
  for (const def of gear) {
    const fresh = createItem(def);
    const eqDef = equipmentDef(def);
    const item = eqDef ? rebuild(fresh, { ...equipState(fresh), refine: refineTable(eqDef).safe }) : fresh;
    data.inventory.push(item);
    if (equip(data, item.uid) !== "ok") data.inventory = data.inventory.filter((i) => i.uid !== item.uid);
  }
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
  // Équipement forgé du palier 1 quand aucun équipement n'est donné.
  equipGear(data, opts.gear ?? TIER1_GEAR[role]);
  botAllocate(data);
  for (const def of BOT_POTIONS) data.inventory.push(createItem(def, { quantity: 9999 }));
  const p = world.addPlayer({ characterId: 1, name: "Bot", data });
  world.setAutoEnabled(p.id, true);
  let currentTargets = "";
  let lastLevel = p.data.level;
  const stopAt = opts.stopAtLevel ?? 10;
  const run: BotRun = { levelTimes: new Map(), deaths: 0, kills: 0, loot: 0, finalLevel: startLevel };
  const ticks = minutes * 60 * 20;
  for (let i = 0; i < ticks; i++) {
    const t = targetsForLevel(p.data.level, zone.info.id);
    if (t.join() !== currentTargets) {
      currentTargets = t.join();
      world.setAutoConfig(p.id, { skillOrder: [], targets: t, potionBelowPct: BOT_POTION_BELOW_PCT, restBelowPct: 50 });
    }
    // Répartition des points façon Ragnarok (voir `BOT_BUILDS`), par le message du joueur.
    if (lastLevel !== p.data.level) {
      lastLevel = p.data.level;
      const copy = structuredClone(p.data);
      for (const [a, n] of Object.entries(botAllocate(copy)) as Array<[Attribute, number]>) world.raiseAttribute(p.id, a, n);
    }
    world.step();
    for (const ev of world.drainEvents()) {
      if (ev.kind === "level_up") run.levelTimes.set(ev.level, world.time);
      if (ev.kind === "death" && ev.target === p.id) run.deaths++;
      if (ev.kind === "death" && ev.target !== p.id) run.kills++;
    }
    for (const o of world.drainOutbox()) if ("items" in o.msg) run.loot += o.msg.items.length;
    // Équipe tout objet trouvé qui vaut mieux que l'objet porté (simplification).
    for (const item of [...p.data.inventory]) {
      const loc = item.equip?.locations[0];
      const slot = loc === "accessory" ? "accessory_1" : loc;
      if (item.kind === "equipment" && slot && itemScore(item) > itemScore(p.data.equipment[slot])) world.equipItem(p.id, item.uid);
    }
    if (p.data.level >= stopAt && run.levelTimes.has(stopAt)) break;
  }
  run.finalLevel = p.data.level;
  return run;
}
