/**
 * Équilibrage du combat avec les stats de Ragnarok pre-renewal (contrat 2.7) : un joueur seul en
 * auto-combat, attributs répartis façon Ragnarok (`BOT_BUILDS`), qui adapte ses cibles à son niveau,
 * tient dans chaque zone et y progresse sans mourir en boucle. `npm run balance` affiche le détail.
 *
 * Le rythme (temps par niveau) n'est plus vérifié ici : la courbe d'XP est celle de Ragnarok (taux x1)
 * et l'XP des monstres sera recalée par le lot monstres (contrat 2.8), qui fixera ses propres bornes.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BUILDS } from "../src/content/progression.ts";
import { gearFor, TIER2_GEAR, TIER3_GEAR } from "../scripts/balance-gear.ts";
import { runBot } from "./sim-helpers.ts";

describe("équilibrage du combat (stats de Ragnarok)", () => {
  const stages = [
    { zone: "jarnvidr", from: 1, to: 10, gear: null, minutes: 45, maxDeaths: 5 },
    { zone: "hrimheidr", from: 10, to: 20, gear: TIER2_GEAR, minutes: 200, maxDeaths: 10 },
    { zone: "nidafjoll", from: 20, to: 30, gear: TIER3_GEAR, minutes: 480, maxDeaths: 30 },
  ] as const;
  for (const st of stages) {
    for (const role of BUILDS) {
      it(`${st.zone}, ${role} : niveau ${st.from} → ${st.to} sans mourir en boucle`, () => {
        const run = runBot(role, st.minutes, {
          zone: st.zone,
          startLevel: st.from,
          ...(st.gear ? { gear: gearFor(st.gear, role) } : {}),
          stopAtLevel: st.to,
          seed: 7,
        });
        assert.ok(run.levelTimes.has(st.to), `niveau ${st.to} non atteint en ${st.minutes} min (niveau ${run.finalLevel})`);
        assert.ok(run.deaths <= st.maxDeaths, `${run.deaths} morts`);
      });
    }
  }
});
