/**
 * Tests de bout en bout (client/e2e) : crée en base un personnage invité d'un niveau donné, prêt à jouer
 * ses quêtes du jour, et écrit sur la sortie standard son jeton en JSON (`{ "name", "token", "quests" }`).
 *
 * Le personnage est celui que suppose le calibrage des quêtes (scripts/quest-calibrate.ts) : niveau atteint
 * en chassant (niveau de métier à JOB_XP_RATIO de l'XP de base), attributs et compétences du bot
 * d'équilibrage, équipement de palier raffiné au palier sûr (2 de 10 à 19, 3 dès 20), réserve de potions de
 * sa tranche bues automatiquement sous 40 % de PV, barre d'auto-combat du bot. Il apparaît en ville.
 *
 * Usage : `npx tsx scripts/e2e-character.ts <classe> <niveau> <nom>` (DATABASE_URL comme le serveur).
 */
import { BASE_CLASSES, type BaseClass, type ItemDefId } from "../../shared/protocol.ts";
import { addJobXp, addXp, computeStats, createItem, defaultAutoConfig, STARTER_WEAPON } from "../src/character.ts";
import { xpToNext } from "../src/content/progression.ts";
import { QUEST_TABLE } from "../src/content/quest-kills.ts";
import { ZONES } from "../src/content/zones.ts";
import { PgCharacterStore } from "../src/persistence.ts";
import { zoneFromDef } from "../src/zone.ts";
import { botAllocate, botBars, botLearn, equipGear, jobCharacter } from "../test/sim-helpers.ts";
import { TIER2_GEAR, TIER3_GEAR } from "./balance-gear.ts";

/** Même hypothèse que le calibrage des quêtes (scripts/quest-calibrate.ts). */
const JOB_XP_RATIO = 0.7;
const POTION_STOCK = 999;

const [jobArg, levelArg, name] = process.argv.slice(2);
const job = jobArg as BaseClass;
const level = Number(levelArg);
if (!BASE_CLASSES.includes(job) || !Number.isInteger(level) || level < 1 || !name) {
  console.error("usage : e2e-character.ts <classe> <niveau> <nom>");
  process.exit(2);
}

const town = zoneFromDef(ZONES.find((z) => z.id === "town")!);
const data = jobCharacter(town.info.id, town.playerSpawn, job);
data.equipment.weapon = createItem(STARTER_WEAPON[job]);
let baseXp = 0;
while (data.level < level) {
  baseXp += xpToNext(data.level) - data.xp;
  addXp(data, xpToNext(data.level) - data.xp);
}
data.xp = 0;
addJobXp(data, Math.round(baseXp * JOB_XP_RATIO));
const gear: ItemDefId[] = level >= 20 ? TIER3_GEAR[job] : level >= 10 ? TIER2_GEAR[job] : [];
equipGear(data, gear);
if (level >= 10) data.inventory.push(createItem(level >= 20 ? "heidrun_mead" : "mead_horn", { quantity: POTION_STOCK }));
botAllocate(data);
botLearn(data);
data.autoCombat.config = { ...defaultAutoConfig(), ...botBars(data), potionBelowPct: 40 };
data.hp = computeStats(data).derived.maxHp;

const store = await PgCharacterStore.connect(process.env.DATABASE_URL ?? "postgres://mmo:mmo@localhost:5432/mmo");
try {
  const { token } = await store.create(name, data);
  console.log(JSON.stringify({ name, token, quests: QUEST_TABLE[level]?.length ?? 0 }));
} finally {
  await store.close();
}
