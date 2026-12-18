/**
 * Équilibrage : simule un joueur seul en auto-combat pour chaque build et affiche le temps
 * (minutes de jeu) pour atteindre chaque niveau, zone par zone. Lancer : `npm run balance`.
 * Les zones 2 et 3 partent du niveau d'entrée avec l'équipement commun du palier précédent.
 */
import { EVOLUTION_MIN_LEVEL, isEvolution, JOBS, type Job } from "../../shared/protocol.ts";
import { runBot, type BotOptions } from "../test/sim-helpers.ts";
import { gearFor, TIER2_GEAR, TIER3_GEAR } from "./balance-gear.ts";

/** Les évolutions ne jouent que les étapes qu'elles peuvent atteindre (niveau `EVOLUTION_MIN_LEVEL` au départ). */
const STAGES: Array<{ label: string; minutes: number; startLevel: number; opts: (build: Job) => BotOptions }> = [
  { label: "Járnviðr 1→10", minutes: 240, startLevel: 1, opts: () => ({ stopAtLevel: 10 }) },
  { label: "Hrímheiðr 10→20", minutes: 600, startLevel: 10, opts: (r) => ({ zone: "hrimheidr", startLevel: 10, gear: gearFor(TIER2_GEAR, r), stopAtLevel: 20 }) },
  { label: "Niðafjöll 20→30", minutes: 1200, startLevel: 20, opts: (r) => ({ zone: "nidafjoll", startLevel: 20, gear: gearFor(TIER3_GEAR, r), stopAtLevel: 30 }) },
];

const only = process.argv[2];
const onlyBuild = process.argv[3];
for (const stage of STAGES) {
  if (only && !stage.label.toLowerCase().startsWith(only)) continue;
  console.log(`--- ${stage.label}`);
  for (const role of JOBS) {
    if (onlyBuild && role !== onlyBuild) continue;
    if (isEvolution(role) && stage.startLevel < EVOLUTION_MIN_LEVEL) continue;
    const t0 = performance.now();
    const r = runBot(role, stage.minutes, { ...stage.opts(role), seed: 1 });
    const lv = [...r.levelTimes].map(([l, t]) => `${l}@${(t / 60).toFixed(0)}`).join(" ");
    console.log(role.padEnd(10), "final", r.finalLevel, "kills", r.kills, "deaths", r.deaths, "|", lv, `(${Math.round(performance.now() - t0)} ms)`);
  }
}
