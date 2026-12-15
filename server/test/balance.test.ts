/**
 * Équilibrage : un joueur seul en auto-combat, qui adapte ses cibles à son niveau,
 * atteint le niveau 10 en 20 à 30 minutes de jeu (tolérance de 15 à 35 minutes, le bot
 * étant plus efficace qu'un joueur réel). `npm run balance` affiche le détail.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
