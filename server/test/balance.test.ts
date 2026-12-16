/**
 * Équilibrage du combat avec les stats de Ragnarok pre-renewal (contrat 2.7) : un joueur seul en
 * auto-combat, attributs répartis façon Ragnarok (`BOT_BUILDS`), qui adapte ses cibles à son niveau,
 * tient dans chaque zone et y progresse sans mourir en boucle. `npm run balance` affiche le détail.
 *
 * Monstres (contrat 2.8) : fiches brutes de Ragnarok, XP comprise. Le bot joue comme un joueur de
 * Ragnarok : il chasse les monstres de son niveau ou plus faibles et boit des potions (voir `sim-helpers`).
 * Le temps imparti borne le rythme ; les morts sont bornées par zone, avec des exceptions pour les builds
 * dont les compétences sont encore provisoires (à resserrer avec les métiers, contrat 2.10).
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
  /** Exceptions mesurées (graine 7) : chasseur face aux Haugbúi agressifs, lanceurs fragiles face aux Dvergar. */
  const deathAllowance: Record<string, number> = { "hrimheidr/hunter": 40, "nidafjoll/runecaster": 130, "nidafjoll/volva": 60 };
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
        const maxDeaths = deathAllowance[`${st.zone}/${role}`] ?? st.maxDeaths;
        assert.ok(run.deaths <= maxDeaths, `${run.deaths} morts (au plus ${maxDeaths})`);
      });
    }
  }
});
