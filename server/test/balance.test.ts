/**
 * Équilibrage : un joueur seul en auto-combat, qui adapte ses cibles à son niveau,
 * atteint le niveau 10 en 20 à 30 minutes de jeu (tolérance de 15 à 35 minutes, le bot
 * étant plus efficace qu'un joueur réel). `npm run balance` affiche le détail.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TIER2_GEAR, TIER3_GEAR } from "../scripts/balance-gear.ts";
import { runBot } from "./sim-helpers.ts";

describe("équilibrage de la progression", () => {
  for (const role of ["guardian", "striker", "support"] as const) {
    it(`${role} : niveau 10 en 15 à 35 minutes, sans mourir en boucle`, () => {
      const run = runBot(role, 45, 7);
      const t = run.levelTimes.get(10);
      assert.ok(t !== undefined, `niveau 10 non atteint en 45 min (niveau ${run.finalLevel})`);
      const minutes = t / 60;
      assert.ok(minutes >= 15 && minutes <= 35, `niveau 10 en ${minutes.toFixed(1)} min`);
      assert.ok(run.deaths <= 5, `${run.deaths} morts`);
      assert.ok(run.loot > 50, "du butin a été ramassé");
    });
  }
});

describe("équilibrage des zones 2 et 3 (rythme décidé : ~2 h puis ~5 h)", () => {
  const stages = [
    { zone: "hrimheidr", from: 10, to: 20, gear: TIER2_GEAR, min: 60, max: 160, minutes: 200 },
    { zone: "nidafjoll", from: 20, to: 30, gear: TIER3_GEAR, min: 200, max: 400, minutes: 480 },
  ] as const;
  for (const st of stages) {
    for (const role of ["guardian", "striker", "support"] as const) {
      it(`${st.zone}, ${role} : niveau ${st.from} → ${st.to} en ${st.min} à ${st.max} minutes`, () => {
        const run = runBot(role, st.minutes, { zone: st.zone, startLevel: st.from, gear: st.gear[role], stopAtLevel: st.to, seed: 7 });
        const t = run.levelTimes.get(st.to);
        assert.ok(t !== undefined, `niveau ${st.to} non atteint (niveau ${run.finalLevel})`);
        const minutes = t / 60;
        assert.ok(minutes >= st.min && minutes <= st.max, `niveau ${st.to} en ${minutes.toFixed(0)} min`);
        assert.ok(run.deaths <= 20, `${run.deaths} morts`);
      });
    }
  }
});
