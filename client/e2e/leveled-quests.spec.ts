/**
 * Bout en bout, dans un vrai navigateur : un personnage de niveau 10 ou 20 de chaque classe de départ
 * prend les quêtes du jour chez Sigrún et l'automatisation les fait toutes jusqu'au rendu, en temps réel.
 *
 * Le personnage est créé en base par `server/scripts/e2e-character.ts` (celui que suppose le calibrage des
 * quêtes : attributs, compétences, équipement de palier, potions, barre d'auto-combat), puis repris dans le
 * navigateur par son jeton, comme un joueur qui revient. Observables dans e2e-report/niveau-NN-<classe>.json.
 */
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { BASE_CLASSES, type BaseClass } from "../../shared/protocol";
import { E2E_GAME_URL } from "../playwright.config";
import { RunObserver } from "./observables";
import { clickNpc, GIVER_NAME, TOWN_NAME } from "./quest-run";

const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "server");
const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://mmo:mmo@localhost:5432/mmo";
const LEVELS = [10, 20];
/** Trois quêtes de ~10 min chacune, plus les trajets (zone plus lointaine) : large marge. */
const ALL_QUESTS_TIMEOUT = 60 * 60_000;

/** Crée le personnage en base ; renvoie son nom, son jeton et le nombre de quêtes du jour à ce niveau. */
function seedCharacter(job: BaseClass, level: number, name: string): { name: string; token: string; quests: number } {
  const out = execFileSync("npx", ["tsx", "scripts/e2e-character.ts", job, String(level), name], {
    cwd: SERVER_DIR,
    env: { ...process.env, DATABASE_URL },
    encoding: "utf8",
  });
  return JSON.parse(out.trim().split("\n").pop()!);
}

for (const level of LEVELS) {
  for (const job of BASE_CLASSES) {
    const run = `niveau-${String(level).padStart(2, "0")}-${job}`;
    // @nuit : parcours en temps réel, lancé chaque nuit (workflow Nuit), jamais sur les PR.
    test(`un ${job} niveau ${level} prend les quêtes chez Sigrún et l'automatisation les rend toutes`, { tag: "@nuit" }, async ({ page }) => {
      test.setTimeout(ALL_QUESTS_TIMEOUT + 5 * 60_000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const observer = new RunObserver(page, run);

      const seeded = seedCharacter(job, level, `E${level}${job.slice(0, 3)}${Date.now().toString(36).slice(-5)}`);
      expect(seeded.quests).toBeGreaterThan(0);
      // Session mémorisée (client/src/storage.ts) : le client propose de reprendre ce personnage.
      await page.addInitScript(
        ([key, value]) => localStorage.setItem(key, value),
        [`projet-mmo.session.${E2E_GAME_URL}`, JSON.stringify({ name: seeded.name, token: seeded.token })],
      );
      await page.goto(`/?server=${encodeURIComponent(E2E_GAME_URL)}`);
      await page.getByRole("button", { name: "Reprendre mon personnage" }).click();

      await expect(page.locator(".minimap .map-title")).toHaveText(TOWN_NAME, { timeout: 15_000 });
      await expect(page.locator(".label.is-self .label-name")).toHaveText(`${seeded.name} · ${level}`);

      const questWin = page.locator(".win-quests");
      const take = questWin.locator(".quest-take", { hasText: "Prendre les quêtes" });
      await expect(async () => {
        if (!(await questWin.isVisible())) await clickNpc(page, GIVER_NAME);
        await expect(take).toBeEnabled({ timeout: 8_000 });
      }).toPass({ timeout: 40_000 });
      const rows = questWin.locator(".quest-row");
      await expect(rows).toHaveCount(seeded.quests);
      await take.click();
      observer.start();

      const tracker = page.locator(".quest-tracker");
      await expect(tracker).toBeVisible();
      await expect(tracker).not.toHaveClass(/paused/);

      try {
        await expect(questWin.locator(".quest-row.claimed")).toHaveCount(seeded.quests, { timeout: ALL_QUESTS_TIMEOUT });
      } finally {
        const report = observer.write();
        console.log(`[observables] ${JSON.stringify({ ...report, quests: undefined })}`);
      }
      await expect(page.locator(".minimap .map-title")).toHaveText(TOWN_NAME);
      await expect(tracker).toBeHidden();
      expect(errors).toEqual([]);
    });
  }
}
