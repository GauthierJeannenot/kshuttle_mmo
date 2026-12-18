/** Règle des 60 % : minutes du niveau 1 au 20 (classes de départ) et du 20 au 30 (évolutions). Usage : `npx tsx scripts/balance-60.ts [graine] [base|evo|classe]`. */
import { BASE_CLASSES, EVOLUTIONS, type Job } from "../../shared/protocol.ts";
import { gearFor, TIER2_GEAR, TIER3_GEAR } from "./balance-gear.ts";
import { runBot } from "../test/sim-helpers.ts";
const seed = Number(process.argv[2] ?? 1);
const only = process.argv[3];
const res: Array<[string, number, number]> = [];
for (const j of BASE_CLASSES as readonly Job[]) {
  if (only && only !== "base" && only !== j) continue;
  const a = runBot(j, 600, { stopAtLevel: 10, seed });
  const b = runBot(j, 900, { zone: "hrimheidr", startLevel: 10, gear: gearFor(TIER2_GEAR, j), stopAtLevel: 20, seed });
  const t = (a.levelTimes.get(10) ?? 36000) / 60 + (b.levelTimes.get(20) ?? 54000) / 60;
  res.push([j, Math.round(t), a.deaths + b.deaths]);
}
const base = Math.min(...res.map((r) => r[1]));
for (const r of res) console.log("1→20 ", r[0].padEnd(11), r[1], "min", (base / r[1] * 100).toFixed(0) + "%", "morts", r[2]);
const ev: Array<[string, number, number]> = [];
for (const j of EVOLUTIONS as readonly Job[]) {
  if (only && only !== "evo" && only !== j) continue;
  const c = runBot(j, 1500, { zone: "nidafjoll", startLevel: 20, gear: gearFor(TIER3_GEAR, j), stopAtLevel: 30, seed });
  ev.push([j, Math.round((c.levelTimes.get(30) ?? 90000) / 60), c.deaths]);
}
const best = Math.min(...ev.map((r) => r[1]));
for (const r of ev) console.log("20→30", r[0].padEnd(11), r[1], "min", (best / r[1] * 100).toFixed(0) + "%", "morts", r[2]);
