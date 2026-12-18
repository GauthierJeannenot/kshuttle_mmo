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
    { zone: "hrimheidr", jobs: BASE_CLASSES as readonly Job[], from: 10, to: 20, gear: TIER2_GEAR, minutes: 150, maxDeaths: 15 },
    { zone: "nidafjoll", jobs: EVOLUTIONS as readonly Job[], from: 20, to: 30, gear: TIER3_GEAR, minutes: 225, maxDeaths: 50 },
  ] as const;
  /** Exceptions mesurées (graine 7, morts) : lanceurs et chasseurs fragiles face aux Dvergar agressifs. */
  const deathAllowance: Record<string, number> = {
    "hrimheidr/archer": 25,
    "hrimheidr/merchant": 30,
    "nidafjoll/hunter": 75,
    "nidafjoll/skald": 115,
    "nidafjoll/runecaster": 150,
    "nidafjoll/vitki": 110,
    "nidafjoll/valkyrie": 75,
    "nidafjoll/shadowblade": 100,
    "nidafjoll/vargr": 75,
    "nidafjoll/smith": 70,
  };
  /** Temps imparti (min) des classes lentes, mesuré graine 7 (+25 % environ). Évolutions : tempo par classe (`JOB_TEMPO`), règle des 60 % testée plus bas. */
  const minutesAllowance: Record<string, number> = {
    "jarnvidr/mage": 135,
    "jarnvidr/support": 120,
    "jarnvidr/merchant": 120,
    "hrimheidr/guardian": 200,
    "hrimheidr/mage": 170,
    "hrimheidr/support": 190,
    "hrimheidr/merchant": 230,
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

/**
 * Règle des 60 % (choix de Gauthier du 18/12/2026) : du niveau 1 au niveau 20, chaque classe de départ met au plus
 * 1/0,6 fois le temps de la plus rapide, en auto-combat seul (graine 7).
 */
describe("règle des 60 % : classes de départ, niveau 1 → 20", () => {
  it("chaque classe de départ va au moins à 60 % du rythme de la plus rapide", () => {
    const minutes = new Map<Job, number>();
    for (const job of BASE_CLASSES) {
      const a = runBot(job, 300, { stopAtLevel: 10, seed: 7 });
      const b = runBot(job, 400, { zone: "hrimheidr", startLevel: 10, gear: gearFor(TIER2_GEAR, job), stopAtLevel: 20, seed: 7 });
      assert.ok(a.levelTimes.has(10) && b.levelTimes.has(20), `${job} n'atteint pas le niveau 20`);
      minutes.set(job, (a.levelTimes.get(10)! + b.levelTimes.get(20)!) / 60);
    }
    const best = Math.min(...minutes.values());
    for (const [job, m] of minutes) assert.ok(best / m >= 0.6, `${job} : ${Math.round(m)} min contre ${Math.round(best)} min (${Math.round((best / m) * 100)} %)`);
  });
});

/**
 * Règle des 60 % pour les évolutions (choix de Gauthier du 18/12/2026, tempo par classe `JOB_TEMPO`) : du niveau 20
 * au niveau 30 dans les Monts, chaque évolution met au plus 1/0,6 fois le temps de la plus rapide (graine 7). La Völva,
 * classe de groupe, en est exemptée.
 */
describe("règle des 60 % : évolutions, niveau 20 → 30", () => {
  it("chaque évolution (sauf la Völva) va au moins à 60 % du rythme de la plus rapide", () => {
    const minutes = new Map<Job, number>();
    for (const job of EVOLUTIONS as readonly Job[]) {
      if (job === "volva") continue;
      const run = runBot(job, 400, { zone: "nidafjoll", startLevel: 20, gear: gearFor(TIER3_GEAR, job), stopAtLevel: 30, seed: 7 });
      assert.ok(run.levelTimes.has(30), `${job} n'atteint pas le niveau 30`);
      minutes.set(job, run.levelTimes.get(30)! / 60);
    }
    const best = Math.min(...minutes.values());
    for (const [job, m] of minutes) assert.ok(best / m >= 0.6, `${job} : ${Math.round(m)} min contre ${Math.round(best)} min (${Math.round((best / m) * 100)} %)`);
  });
});
