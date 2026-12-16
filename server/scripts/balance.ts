/**
 * Équilibrage : simule un joueur seul en auto-combat pour chaque build et affiche le temps
 * (minutes de jeu) pour atteindre chaque niveau, zone par zone. Lancer : `npm run balance`.
 * Les zones 2 et 3 partent du niveau d'entrée avec l'équipement commun du palier précédent.
 */
import type { Build } from "../../shared/protocol.ts";
import { BUILDS } from "../src/content/progression.ts";
import { runBot, type BotOptions } from "../test/sim-helpers.ts";
import { gearFor, TIER2_GEAR, TIER3_GEAR } from "./balance-gear.ts";

const STAGES: Array<{ label: string; minutes: number; opts: (build: Build) => BotOptions }> = [
  { label: "Járnviðr 1→10", minutes: 45, opts: () => ({ stopAtLevel: 10 }) },
  { label: "Hrímheiðr 10→20", minutes: 200, opts: (r) => ({ zone: "hrimheidr", startLevel: 10, gear: gearFor(TIER2_GEAR, r), stopAtLevel: 20 }) },
  { label: "Niðafjöll 20→30", minutes: 480, opts: (r) => ({ zone: "nidafjoll", startLevel: 20, gear: gearFor(TIER3_GEAR, r), stopAtLevel: 30 }) },
];

const only = process.argv[2];
const onlyBuild = process.argv[3];
for (const stage of STAGES) {
  if (only && !stage.label.toLowerCase().startsWith(only)) continue;
  console.log(`--- ${stage.label}`);
  for (const role of BUILDS) {
    if (onlyBuild && role !== onlyBuild) continue;
    const t0 = performance.now();
    const r = runBot(role, stage.minutes, { ...stage.opts(role), seed: 1 });
    const lv = [...r.levelTimes].map(([l, t]) => `${l}@${(t / 60).toFixed(0)}`).join(" ");
    console.log(role.padEnd(10), "final", r.finalLevel, "kills", r.kills, "deaths", r.deaths, "|", lv, `(${Math.round(performance.now() - t0)} ms)`);
  }
}
