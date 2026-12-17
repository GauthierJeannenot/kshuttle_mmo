/**
 * Tableau Markdown des observables de bout en bout (un rapport JSON par parcours dans e2e-report/).
 * Lancer : `npm run e2e:report` (le workflow « Nuit » l'ajoute au résumé de la tâche GitHub Actions).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPORT_DIR, type RunReport } from "./observables";

const min = (ms: number) => (ms / 60_000).toFixed(1);

const files = existsSync(REPORT_DIR) ? readdirSync(REPORT_DIR).filter((f) => f.endsWith(".json")).sort() : [];
const reports = files.map((f) => JSON.parse(readFileSync(join(REPORT_DIR, f), "utf8")) as RunReport);

const lines: string[] = ["## Observables des parcours de bout en bout", ""];
if (reports.length === 0) {
  lines.push("Aucun rapport (les parcours n'ont pas démarré).");
} else {
  lines.push(
    "| Parcours | Métier | Niveau | Durée (min) | Hors ville (min) | Victoires | Victoires/min | XP/min | Monnaie | Morts | Potions | PV min | Quêtes rendues |",
    "|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  );
  for (const r of reports) {
    const claimed = r.quests.filter((q) => q.claimedAtMs !== null).length;
    lines.push(
      `| ${r.run} | ${r.build} | ${r.levelStart} → ${r.levelEnd} | ${min(r.durationMs)} | ${min(r.outsideTownMs)} | ${r.kills} | ${r.killsPerMin} | ${r.xpPerMin} | ${r.currencyGained} | ${r.deaths} | ${r.potions} | ${r.minHpPct} % | ${claimed}/${r.quests.length} |`,
    );
  }
  lines.push("", "### Détail par quête", "", "| Parcours | Monstre | Victoires | Objectif atteint (min) | Rendue (min) |", "|---|---|---:|---:|---:|");
  for (const r of reports) {
    for (const q of r.quests) {
      const at = (ms: number | null) => (ms === null ? "—" : min(ms));
      lines.push(`| ${r.run} | ${q.monster} | ${q.kills}/${q.target} | ${at(q.doneAtMs)} | ${at(q.claimedAtMs)} |`);
    }
  }
}
console.log(lines.join("\n"));
