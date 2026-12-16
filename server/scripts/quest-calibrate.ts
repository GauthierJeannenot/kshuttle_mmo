/**
 * Calibrage des quêtes journalières : pour chaque niveau de joueur (1 à 30), prend les types de
 * monstres par proximité de niveau, simule un joueur seul en auto-combat sur ce seul type pendant
 * `DAILY_QUESTS.minutes` et compte ses victoires (trois rôles), jusqu'à trouver 3 monstres faisables.
 * Équipement : celui du bot d'équilibrage (aucun avant 10, palier 2 de 10 à 19, palier 3 ensuite),
 * plus une réserve de potions de sa tranche, bues automatiquement sous 40 % de PV.
 * Chaque rôle joue son premier build, attributs répartis comme le bot d'équilibrage (`botAllocate`).
 * Niveaux calibrés : ceux des zones actuelles (1 à 30) ; au-delà, repli sur la proximité de niveau.
 * Écrit `src/content/quest-kills.ts`. Lancer : `npm run quest-calibrate`.
 */
import { writeFileSync } from "node:fs";
import { DAILY_QUESTS, type Attribute, type ItemDefId, type MonsterTypeId, type Role } from "../../shared/protocol.ts";
import { addXp, createItem, newCharacterData } from "../src/character.ts";
import { ROLE_BUILDS, xpToNext } from "../src/content/progression.ts";
import { ZONES } from "../src/content/zones.ts";
import { MONSTER_TYPES, MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { World } from "../src/world.ts";
import { zoneFromDef } from "../src/zone.ts";
import { botAllocate } from "../test/sim-helpers.ts";
import { TIER2_GEAR, TIER3_GEAR } from "./balance-gear.ts";

const ROLES: Role[] = ["striker", "guardian", "support"];

function zoneOfType(type: MonsterTypeId) {
  const def = ZONES.find((z) => Object.values(z.spawns).includes(type));
  if (!def) throw new Error(`type sans zone : ${type}`);
  return zoneFromDef(def);
}

function gearFor(level: number, role: Role): ItemDefId[] {
  if (level >= 20) return TIER3_GEAR[role];
  if (level >= 10) return TIER2_GEAR[role];
  // Arme de départ, comme le bot d'équilibrage.
  return [role === "support" ? "seidr_wand" : "ash_blade"];
}

/** Dernier niveau calibré : le plus haut des zones de chasse actuelles (leurs monstres peuvent être plus bas). */
const LAST_LEVEL = Math.max(...ZONES.filter((z) => Object.keys(z.spawns).length > 0).map((z) => z.levels[1]));

/** Victoires d'un joueur parti du niveau `level` sur `type` en `minutes` de jeu (il peut monter de niveau, comme en vrai). */
function killsIn(level: number, type: MonsterTypeId, role: Role, minutes: number, seed: number): number {
  let s = seed;
  const rng = () => ((s = (s * 1664525 + 1013904223) % 4294967296), s / 4294967296);
  const zone = zoneOfType(type);
  const world = new World(zone, { rng });
  const data = newCharacterData(zone.info.id, zone.playerSpawn, ROLE_BUILDS[role][0]);
  while (data.level < level) addXp(data, xpToNext(data.level) - data.xp);
  data.xp = 0;
  data.hp = Number.MAX_SAFE_INTEGER;
  for (const def of gearFor(level, role)) {
    const item = createItem(def, { rarity: "common", rng: () => 0 });
    if (item.slot) data.equipment[item.slot] = item;
  }
  data.inventory.push(createItem(level >= 20 ? "heidrun_mead" : level >= 10 ? "mead_horn" : "mead_sip", { quantity: 999 }));
  botAllocate(data);
  const p = world.addPlayer({ characterId: 1, name: "Bot", data });
  world.setAutoEnabled(p.id, true);
  world.setAutoConfig(p.id, { skillOrder: [], targets: [type], potionBelowPct: 40, restBelowPct: 50 });
  let kills = 0;
  let lastLevel = p.data.level;
  for (let i = 0; i < minutes * 60 * 20; i++) {
    if (lastLevel !== p.data.level) {
      lastLevel = p.data.level;
      const copy = structuredClone(p.data);
      for (const [a, n] of Object.entries(botAllocate(copy)) as Array<[Attribute, number]>) world.raiseAttribute(p.id, a, n);
    }
    world.step();
    for (const ev of world.drainEvents()) if (ev.kind === "death" && ev.target !== p.id) kills++;
    world.drainOutbox();
  }
  return kills;
}

/** Un monstre est retenu si chaque rôle en tue au moins `MIN_KILLS` dans le temps visé (sinon : trop fort seul). */
const MIN_KILLS = 10;

/** Types de monstres par proximité de niveau avec `level` (à égalité : le plus faible). */
function byCloseness(level: number): MonsterTypeId[] {
  return [...MONSTER_TYPES].sort((a, b) => Math.abs(a.level - level) - Math.abs(b.level - level) || a.level - b.level).map((t) => t.id);
}

const table: Record<number, Array<[MonsterTypeId, number]>> = {};
for (let level = 1; level <= LAST_LEVEL; level++) {
  const chosen: Array<[MonsterTypeId, number]> = [];
  const parts: string[] = [];
  for (const type of byCloseness(level)) {
    if (chosen.length >= DAILY_QUESTS.perDay) break;
    const counts = ROLES.map((r, i) => killsIn(level, type, r, DAILY_QUESTS.minutes, 11 + i));
    if (Math.min(...counts) < MIN_KILLS) {
      parts.push(`${type} écarté (${counts.join("/")})`);
      continue;
    }
    chosen.push([type, counts.reduce((a, b) => a + b, 0) / counts.length]);
    parts.push(`${type} (${counts.join("/")})`);
  }
  // Moins de monstres faisables que de quêtes : chaque quête dure d'autant plus longtemps.
  const scale = DAILY_QUESTS.perDay / chosen.length;
  table[level] = chosen
    .map(([t, k]) => [t, Math.round(k * scale)] as [MonsterTypeId, number])
    .sort((a, b) => MONSTER_TYPES_BY_ID.get(a[0])!.level - MONSTER_TYPES_BY_ID.get(b[0])!.level);
  console.log(`niveau ${level} : ${table[level]!.map(([t, k]) => `${t} ${k}`).join(" · ")}   [${parts.join(" · ")}]`);
}

const body = Object.entries(table)
  .map(([level, list]) => `  ${level}: [${list.map(([t, k]) => `["${t}", ${k}]`).join(", ")}],`)
  .join("\n");
writeFileSync(
  new URL("../src/content/quest-kills.ts", import.meta.url),
  `/**
 * Quêtes journalières par niveau du joueur quand elles sont données : types de monstres et victoires
 * demandées, pour environ \`DAILY_QUESTS.minutes\` d'auto-combat seul par quête (moyenne des trois rôles).
 * Un monstre que l'un des rôles ne tue pas assez seul est écarté au profit du suivant par proximité de
 * niveau ; s'il reste moins de \`DAILY_QUESTS.perDay\` monstres, chaque quête est allongée d'autant.
 * Fichier généré par \`npm run quest-calibrate\` (scripts/quest-calibrate.ts) : ne pas modifier à la main.
 */

import type { MonsterTypeId } from "../../../shared/protocol.ts";

export const QUEST_TABLE: Record<number, ReadonlyArray<readonly [MonsterTypeId, number]>> = {
${body}
};
`,
);
