/**
 * Équilibrage du combat avec les stats de Ragnarok pre-renewal (contrat 2.7) : un joueur seul en
 * auto-combat, attributs répartis façon Ragnarok (`BOT_BUILDS`), qui adapte ses cibles à son niveau,
 * tient dans chaque zone et y progresse sans mourir en boucle. `npm run balance` affiche le détail.
 *
 * Monstres (contrat 2.8) : fiches brutes de Ragnarok, XP comprise. Le bot joue comme un joueur de
 * Ragnarok : il chasse les monstres de son niveau ou plus faibles et boit des potions (voir `sim-helpers`).
 * Le temps imparti borne le rythme ; les morts sont bornées par zone, avec des exceptions pour les builds
 * dont les compétences sont encore provisoires.
 *
 * Métiers (contrat 2.11) : le bot apprend ses compétences à chaque niveau de métier (`botLearn`), et arrive dans une
 * zone avec le métier d'un vrai joueur (`realisticJobXp`).
 *
 * Taux du 18/12/2026 (XP de base ×0,2, métier ×25, évolution au niveau 20, réapparition en 30 s) : les classes de
 * départ jouent les zones 1 et 2, les évolutions la zone 3 (seule atteignable après évolution). Bornes = mesure
 * graine 7 + 25 % environ ; elles figent le rythme actuel, l'écart entre classes est traité à part.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BASE_CLASSES, EVOLUTIONS, type Job } from "../../shared/protocol.ts";
import { gearFor, TIER2_GEAR, TIER3_GEAR } from "../scripts/balance-gear.ts";
import { runBot } from "./sim-helpers.ts";

describe("équilibrage du combat (stats de Ragnarok)", () => {
  const stages = [
    { zone: "jarnvidr", jobs: BASE_CLASSES as readonly Job[], from: 1, to: 10, gear: null, minutes: 110, maxDeaths: 5 },
    { zone: "hrimheidr", jobs: BASE_CLASSES as readonly Job[], from: 10, to: 20, gear: TIER2_GEAR, minutes: 140, maxDeaths: 15 },
    { zone: "nidafjoll", jobs: EVOLUTIONS as readonly Job[], from: 20, to: 30, gear: TIER3_GEAR, minutes: 150, maxDeaths: 30 },
  ] as const;
  /** Exceptions mesurées (graine 7, morts) : lanceurs et chasseurs fragiles face aux Dvergar et aux Trolls. */
  const deathAllowance: Record<string, number> = {
    "hrimheidr/merchant": 35,
    "nidafjoll/hunter": 50,
    "nidafjoll/skald": 170,
    "nidafjoll/runecaster": 310,
    "nidafjoll/vitki": 290,
    "nidafjoll/shadowblade": 60,
  };
  /** Temps imparti (min) des classes lentes, mesuré graine 7 : à resserrer avec la règle des 60 % de la meilleure. */
  const minutesAllowance: Record<string, number> = {
    "jarnvidr/mage": 190,
    "jarnvidr/support": 150,
    "hrimheidr/mage": 300,
    "hrimheidr/support": 300,
    "hrimheidr/merchant": 230,
    "nidafjoll/skald": 220,
    "nidafjoll/runecaster": 500,
    "nidafjoll/vitki": 520,
    "nidafjoll/valkyrie": 430,
  };
  /**
   * Classe de groupe (contrat 2.11) : comme le prêtre de Ragnarok, la Völva n'a qu'un sort d'attaque (Étincelle de
   * seiðr) et ne chasse pas seule les Monts sombres.
   */
  const groupOnly = new Set(["nidafjoll/volva"]);
  for (const st of stages) {
    for (const role of st.jobs) {
      const key = `${st.zone}/${role}`;
      const minutes = minutesAllowance[key] ?? st.minutes;
      if (groupOnly.has(key)) continue;
      it(`${st.zone}, ${role} : niveau ${st.from} → ${st.to} sans mourir en boucle`, () => {
        const run = runBot(role, minutes, {
          zone: st.zone,
          startLevel: st.from,
          ...(st.gear ? { gear: gearFor(st.gear, role) } : {}),
          stopAtLevel: st.to,
          seed: 7,
        });
        assert.ok(run.levelTimes.has(st.to), `niveau ${st.to} non atteint en ${minutes} min (niveau ${run.finalLevel})`);
        const maxDeaths = deathAllowance[key] ?? st.maxDeaths;
        assert.ok(run.deaths <= maxDeaths, `${run.deaths} morts (au plus ${maxDeaths})`);
      });
    }
  }
});
