/**
 * Calibrage des quêtes journalières : pour chaque niveau de joueur (1 à 30), prend les types de
 * monstres par proximité de niveau, simule un joueur seul en auto-combat sur ce seul type pendant
 * `DAILY_QUESTS.minutes` et compte ses victoires (trois rôles), jusqu'à trouver 3 monstres faisables.
 * Le bot joue comme un vrai joueur (niveau de métier compris, compétences apprises au fil des niveaux), pas comme le bot d'équilibrage : avant le niveau 10, seulement l'arme
 * de départ de sa classe et aucune réserve de potions ; ensuite l'équipement de palier 2 (10 à 19) ou 3
 * (20 et plus) et une réserve de potions de sa tranche, bues automatiquement sous 40 % de PV.
 * Un monstre est retenu si les trois rôles en tuent assez ; victoires demandées : celles du rôle le plus lent,
 * pour que la quête tienne en `minutes` pour tous.
 * S'il y a moins de monstres faisables que de quêtes, il y a moins de quêtes ce jour-là (pas de quête allongée).
 * Trois classes de départ (archer, gardien, acolyte), attributs et compétences du bot d'équilibrage.
 * Niveaux calibrés : ceux des zones actuelles (1 à 30) ; au-delà, repli sur la proximité de niveau.
 * Écrit `src/content/quest-kills.ts`. Lancer : `npm run quest-calibrate`.
 */
import { writeFileSync } from "node:fs";
import { BASE_CLASSES, baseClassOf, CURABLE_AILMENTS, DAILY_QUESTS, type Attribute, type ItemDefId, type Job, type MonsterTypeId } from "../../shared/protocol.ts";
import { addJobXp, addXp, createItem, STARTER_WEAPON } from "../src/character.ts";
import { xpToNext } from "../src/content/progression.ts";
import { ZONES } from "../src/content/zones.ts";
import { MONSTER_TYPES, MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { World } from "../src/world.ts";
import { zoneFromDef } from "../src/zone.ts";
import { botAllocate, botLearn, botBars, equipGear, jobCharacter, realisticJobXp } from "../test/sim-helpers.ts";
import { TIER2_GEAR, TIER3_GEAR } from "./balance-gear.ts";

/** Les quêtes sont les mêmes pour toutes les classes et doivent être faciles pour chacune : les 6 classes de départ. */
const ROLES: Job[] = [...BASE_CLASSES];

function zoneOfType(type: MonsterTypeId) {
  const def = ZONES.find((z) => Object.values(z.spawns).includes(type));
  if (!def) throw new Error(`type sans zone : ${type}`);
  return zoneFromDef(def);
}

/** Équipement d'un joueur de ce niveau : rien de plus que l'arme de départ avant 10. */
function gearFor(level: number, build: Job): ItemDefId[] {
  if (level >= 20) return TIER3_GEAR[build];
  if (level >= 10) return TIER2_GEAR[build];
  return [];
}

/** Dernier niveau calibré : le plus haut des zones de chasse actuelles (leurs monstres peuvent être plus bas). */
const LAST_LEVEL = Math.max(...ZONES.filter((z) => Object.keys(z.spawns).length > 0).map((z) => z.levels[1]));

/** Victoires d'un joueur parti du niveau `level` sur `type` en `minutes` de jeu (il peut monter de niveau, comme en vrai). */
function killsIn(level: number, type: MonsterTypeId, role: Job, minutes: number, seed: number): { kills: number; deaths: number } {
  let s = seed;
  const rng = () => ((s = (s * 1664525 + 1013904223) % 4294967296), s / 4294967296);
  const zone = zoneOfType(type);
  const world = new World(zone, { rng });
  const data = jobCharacter(zone.info.id, zone.playerSpawn, role);
  data.equipment.weapon = createItem(STARTER_WEAPON[baseClassOf(role)]);
  // Niveau de métier d'un vrai joueur : XP de métier gagnée en chassant (realisticJobXp, taux du serveur compris).
  let baseXp = 0;
  while (data.level < level) {
    baseXp += xpToNext(data.level) - data.xp;
    addXp(data, xpToNext(data.level) - data.xp);
  }
  data.xp = 0;
  addJobXp(data, realisticJobXp(baseXp));
  data.hp = Number.MAX_SAFE_INTEGER;
  equipGear(data, gearFor(level, role));
  if (level >= 10) data.inventory.push(createItem(level >= 20 ? "heidrun_mead" : "mead_horn", { quantity: 999 }));
  botAllocate(data);
  botLearn(data);
  const p = world.addPlayer({ characterId: 1, name: "Bot", data });
  world.setAutoEnabled(p.id, true);
  const configure = () =>
    world.setAutoConfig(p.id, { ...botBars(p.data), targets: [type], potionBelowPct: 40, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [...CURABLE_AILMENTS], bosses: "avoid" });
  configure();
  let kills = 0;
  let deaths = 0;
  let lastLevel = p.data.level;
  let lastJobLevel = p.data.jobs[p.data.job]?.level ?? 1;
  for (let i = 0; i < minutes * 60 * 20; i++) {
    if (lastLevel !== p.data.level) {
      lastLevel = p.data.level;
      const copy = structuredClone(p.data);
      for (const [a, n] of Object.entries(botAllocate(copy)) as Array<[Attribute, number]>) world.raiseAttribute(p.id, a, n);
    }
    // Niveau de métier gagné en chassant : le bot dépense ses points de compétence et refait sa barre.
    const jobLevel = p.data.jobs[p.data.job]?.level ?? 1;
    if (jobLevel !== lastJobLevel) {
      lastJobLevel = jobLevel;
      for (const id of botLearn(structuredClone(p.data))) world.learn(p.id, id);
      configure();
    }
    world.step();
    for (const ev of world.drainEvents()) {
      if (ev.kind === "death" && ev.target !== p.id) kills++;
      if (ev.kind === "death" && ev.target === p.id) deaths++;
    }
    world.drainOutbox();
  }
  return { kills, deaths };
}

/**
 * Un monstre est retenu si chaque classe en tue au moins `MIN_KILLS` dans le temps visé et y meurt au plus
 * `MAX_DEATHS` fois (quête facile pour toutes, choix de Gauthier du 18/12/2026) ; sinon il est trop fort seul.
 */
const MIN_KILLS = 10;
const MAX_DEATHS = 1;

/** Types de monstres par proximité de niveau avec `level` (à égalité : le plus faible). */
function byCloseness(level: number): MonsterTypeId[] {
  return MONSTER_TYPES.filter((t) => !t.mvp && !t.escort).sort((a, b) => Math.abs(a.level - level) - Math.abs(b.level - level) || a.level - b.level).map((t) => t.id);
}

const table: Record<number, Array<[MonsterTypeId, number]>> = {};
for (let level = 1; level <= LAST_LEVEL; level++) {
  const chosen: Array<[MonsterTypeId, number]> = [];
  const parts: string[] = [];
  for (const type of byCloseness(level)) {
    if (chosen.length >= DAILY_QUESTS.perDay) break;
    const runs = ROLES.map((r, i) => killsIn(level, type, r, DAILY_QUESTS.minutes, 11 + i));
    const slowest = Math.min(...runs.map((r) => r.kills));
    const label = runs.map((r) => `${r.kills}${r.deaths > 0 ? `†${r.deaths}` : ""}`).join("/");
    if (slowest < MIN_KILLS || runs.some((r) => r.deaths > MAX_DEATHS)) {
      parts.push(`${type} écarté (${label})`);
      continue;
    }
    chosen.push([type, slowest]);
    parts.push(`${type} (${label})`);
  }
  table[level] = chosen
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
 * demandées, pour environ \`DAILY_QUESTS.minutes\` d'auto-combat seul par quête (classe de départ la plus lente, équipement
 * d'un vrai joueur : arme de départ seule avant le niveau 10). Un monstre qu'une des classes ne tue pas assez seule, ou
 * sur lequel elle meurt plus d'une fois, est écarté au profit du suivant par proximité de niveau ; s'il en reste moins que \`DAILY_QUESTS.perDay\`, il y a
 * moins de quêtes ce jour-là.
 * Fichier généré par \`npm run quest-calibrate\` (scripts/quest-calibrate.ts) : ne pas modifier à la main.
 */

import type { MonsterTypeId } from "../../../shared/protocol.ts";

export const QUEST_TABLE: Record<number, ReadonlyArray<readonly [MonsterTypeId, number]>> = {
${body}
};
`,
);
