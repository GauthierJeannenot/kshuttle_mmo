/**
 * Équilibrage des évolutions sur leurs barres types (choix de Gauthier du 18/12/2026) : minutes du niveau 20 au 30
 * dans les Monts de Niðafjöll, en auto-combat seul, moyenne sur plusieurs graines ; rythme rapporté à la plus rapide.
 * Cibles : `top` au moins 60 %, `hybrid` environ 70 %, `group` sans cible.
 * Usage : `npx tsx scripts/balance-evolutions.ts [graines, ex. 7,8,9] [build…]`.
 */
import { REFERENCE_BUILDS } from "../src/content/reference-builds.ts";
import { runBot } from "../test/sim-helpers.ts";

const seeds = (process.argv[2] ?? "7").split(",").map(Number);
const only = process.argv.slice(3);
const rows: Array<{ id: string; solo: string; minutes: number; deaths: number; level: number }> = [];
for (const b of REFERENCE_BUILDS) {
  if (only.length > 0 && !only.includes(b.id)) continue;
  let minutes = 0;
  let deaths = 0;
  let level = 0;
  for (const seed of seeds) {
    const run = runBot(b.job, 600, { zone: "nidafjoll", startLevel: 20, stopAtLevel: 30, seed, reference: b });
    minutes += (run.levelTimes.get(30) ?? 36_000) / 60;
    deaths += run.deaths;
    level += run.finalLevel;
  }
  rows.push({ id: b.id, solo: b.solo, minutes: minutes / seeds.length, deaths: deaths / seeds.length, level: level / seeds.length });
}
const best = Math.min(...rows.filter((r) => r.solo !== "group").map((r) => r.minutes));
for (const r of rows.sort((a, b) => a.minutes - b.minutes)) {
  console.log(`${r.id.padEnd(12)} ${r.solo.padEnd(7)} ${Math.round(r.minutes).toString().padStart(4)} min  ${((best / r.minutes) * 100).toFixed(0).padStart(3)} %  morts ${r.deaths.toFixed(1).padStart(5)}  niveau ${r.level.toFixed(1)}`);
}
