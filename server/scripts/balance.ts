/**
 * Équilibrage : simule un joueur seul en auto-combat pour chaque rôle et affiche le temps
 * (minutes de jeu) pour atteindre chaque niveau. Lancer : `npm run balance`.
 */
import { runBot } from "../test/sim-helpers.ts";
for (const role of ["striker", "guardian", "support"] as const) {
  for (const seed of [1, 2]) {
    const t0 = performance.now();
    const r = runBot(role, 45, seed);
    const lv = [...r.levelTimes].map(([l, t]) => `${l}@${(t / 60).toFixed(1)}`).join(" ");
    console.log(role, seed, "final", r.finalLevel, "kills", r.kills, "deaths", r.deaths, "loot", r.loot, "|", lv, `(${Math.round(performance.now() - t0)} ms)`);
  }
}
