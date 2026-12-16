/**
 * Quêtes journalières : règles pures, sans réseau ni simulation.
 *
 * Chaque jour (heure de Paris), le joueur reçoit d'office `DAILY_QUESTS.perDay` quêtes : vaincre
 * N monstres d'un type, parmi les types dont le niveau est le plus proche du sien. N est calibré au bot
 * (`content/quest-kills.ts`) pour qu'une quête prenne environ `DAILY_QUESTS.minutes` d'auto-combat.
 * Les victoires comptent comme les paliers de chasse. La quête se rend au donneur de quêtes, en ville.
 * Récompense : monnaie 15 × niveau du joueur (au moment où la quête est donnée), XP de 10 victoires
 * du monstre, 3 unités de son matériau commun.
 */

import { DAILY_QUESTS, type DailyQuest, type ItemDefId, type MonsterTypeId } from "../../shared/protocol.ts";
import type { CharacterData, StoredQuest } from "./character.ts";
import { ITEMS_BY_ID } from "./content/items.ts";
import { LOOT_TABLES } from "./content/loot.ts";
import { QUEST_TABLE } from "./content/quest-kills.ts";
import { MONSTER_TYPES, MONSTER_TYPES_BY_ID } from "./content/monsters.ts";

export const QUEST_TIME_ZONE = "Europe/Paris";
/** Zone de la messagère, où l'on prend et rend les quêtes. */
export const QUEST_GIVER_ZONE = "town";
export const QUEST_CURRENCY_PER_LEVEL = 15;
export const QUEST_XP_KILLS = 10;
export const QUEST_MATERIAL_QUANTITY = 3;

const PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: QUEST_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parisParts(ms: number): { y: number; m: number; d: number; h: number; min: number; s: number } {
  const get = (type: string) => Number(PARTS.formatToParts(new Date(ms)).find((p) => p.type === type)!.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), min: get("minute"), s: get("second") };
}

/** Jour à Paris, `AAAA-MM-JJ`. */
export function questDay(ms: number): string {
  const { y, m, d } = parisParts(ms);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Décalage de Paris par rapport à UTC à l'instant `ms`, en ms (heure d'hiver : 1 h, d'été : 2 h). */
function parisOffset(ms: number): number {
  const p = parisParts(ms);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(ms / 1000) * 1000;
}

/** Victoires demandées si le calibrage ne couvre pas ce monstre à ce niveau. */
export const QUEST_DEFAULT_KILLS = 30;

/**
 * Surcharge de test du nombre de victoires (variable d'environnement `QUEST_KILLS_OVERRIDE`, lue au
 * démarrage dans `main.ts`) : raccourcit les quêtes pour le test de bout en bout, sans toucher au
 * calibrage du jeu. `null` en jeu normal.
 */
let questKillsOverride: number | null = null;

export function setQuestKillsOverride(kills: number | null): void {
  if (kills !== null && (!Number.isInteger(kills) || kills < 1)) throw new Error(`surcharge de victoires invalide : ${kills}`);
  questKillsOverride = kills;
}

/** Victoires demandées pour `type`, quête donnée au niveau `level` (table calibrée au bot). */
export function questTarget(type: MonsterTypeId, level: number): number {
  if (questKillsOverride !== null) return questKillsOverride;
  return QUEST_TABLE[level]?.find(([t]) => t === type)?.[1] ?? QUEST_DEFAULT_KILLS;
}

/** Prochain minuit à Paris après `ms`, en ms Unix. */
export function nextQuestReset(ms: number): number {
  const { y, m, d } = parisParts(ms);
  const localMidnight = Date.UTC(y, m - 1, d + 1);
  // Deux passes : le décalage peut changer entre maintenant et minuit (changement d'heure).
  let t = localMidnight - parisOffset(ms);
  t = localMidnight - parisOffset(t);
  return t;
}

/**
 * Types de monstres des quêtes du jour pour `level` : ceux de la table calibrée (les plus proches du
 * niveau parmi ceux que chaque rôle tue seul), sinon les `perDay` plus proches du niveau.
 */
export function questMonsterTypes(level: number): MonsterTypeId[] {
  const calibrated = QUEST_TABLE[level];
  if (calibrated && calibrated.length > 0) return calibrated.map(([t]) => t);
  return MONSTER_TYPES.filter((t) => !t.mvp && !t.escort)
    .sort((a, b) => Math.abs(a.level - level) - Math.abs(b.level - level) || a.level - b.level)
    .slice(0, DAILY_QUESTS.perDay)
    .sort((a, b) => a.level - b.level)
    .map((t) => t.id);
}

/** Matériau commun d'un monstre : le premier matériau commun de sa table de butin. */
export function commonMaterial(type: MonsterTypeId): ItemDefId {
  for (const entry of LOOT_TABLES[type] ?? []) {
    if (!entry.item) continue;
    const def = ITEMS_BY_ID.get(entry.item);
    if (def?.kind === "material" && def.rarity === "common") return def.id;
  }
  throw new Error(`pas de matériau commun pour ${type}`);
}

/** Donne les quêtes du jour si elles ne le sont pas encore. Renvoie vrai si elles ont changé. */
export function ensureQuests(c: CharacterData, nowMs: number): boolean {
  const day = questDay(nowMs);
  if (c.quests.day === day) return false;
  c.quests = {
    day,
    taken: false,
    auto: false,
    list: questMonsterTypes(c.level).map((monsterType, i) => ({ id: `${day}-${i + 1}`, monsterType, kills: 0, claimed: false, level: c.level })),
  };
  return true;
}

/** Quête en cours de l'automatisation : la première ni finie ni rendue, du monstre le plus faible au plus fort. */
export function currentQuest(c: CharacterData): StoredQuest | null {
  const open = c.quests.list
    .filter((q) => !q.claimed)
    .sort((a, b) => MONSTER_TYPES_BY_ID.get(a.monsterType)!.level - MONSTER_TYPES_BY_ID.get(b.monsterType)!.level);
  return open[0] ?? null;
}

/** Une victoire sur `type` : avance les quêtes du jour concernées. Renvoie vrai si une a avancé. */
export function advanceQuests(c: CharacterData, type: MonsterTypeId): boolean {
  if (!c.quests.taken) return false;
  let changed = false;
  for (const q of c.quests.list) {
    if (q.monsterType !== type || q.claimed || q.kills >= questTarget(q.monsterType, q.level)) continue;
    q.kills++;
    changed = true;
  }
  return changed;
}

export function questReward(q: StoredQuest): DailyQuest["reward"] {
  const monster = MONSTER_TYPES_BY_ID.get(q.monsterType)!;
  const material = ITEMS_BY_ID.get(commonMaterial(q.monsterType));
  if (material?.kind !== "material") throw new Error(`matériau de quête invalide pour ${q.monsterType}`);
  return {
    currency: QUEST_CURRENCY_PER_LEVEL * q.level,
    xp: QUEST_XP_KILLS * monster.xp,
    jobXp: QUEST_XP_KILLS * monster.jobXp,
    item: { item: material.id, name: material.name, rarity: material.rarity, quantity: QUEST_MATERIAL_QUANTITY },
  };
}

export function toDailyQuest(q: StoredQuest): DailyQuest {
  const target = questTarget(q.monsterType, q.level);
  return { id: q.id, monsterType: q.monsterType, target, kills: Math.min(q.kills, target), claimed: q.claimed, reward: questReward(q) };
}

/** Quêtes relues de la base : entrées mal formées ou monstres disparus du contenu ignorés. */
export function parseQuests(raw: unknown): CharacterData["quests"] {
  const r = raw as { day?: unknown; list?: unknown } | null;
  if (!r || typeof r.day !== "string" || !Array.isArray(r.list)) return { day: "", list: [], taken: false, auto: false };
  const list: StoredQuest[] = [];
  for (const v of r.list as Array<Partial<StoredQuest> | null>) {
    if (!v || typeof v.id !== "string" || typeof v.monsterType !== "string" || !MONSTER_TYPES_BY_ID.has(v.monsterType)) continue;
    if (!Number.isInteger(v.kills) || !Number.isInteger(v.level) || typeof v.claimed !== "boolean") continue;
    list.push({ id: v.id, monsterType: v.monsterType, kills: Math.max(0, v.kills!), claimed: v.claimed, level: Math.max(1, v.level!) });
  }
  // Avant l'automatisation (contrat 2.4), les quêtes comptaient dès qu'elles étaient données.
  const taken = typeof (r as { taken?: unknown }).taken === "boolean" ? ((r as { taken: boolean }).taken) : true;
  const auto = (r as { auto?: unknown }).auto === true;
  return { day: r.day, list, taken, auto };
}
