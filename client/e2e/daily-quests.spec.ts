/**
 * Bout en bout, dans un vrai navigateur : un nouveau personnage (niveau 1) de chaque classe de départ apparaît en ville,
 * va voir Sigrún, prend les quêtes du jour, puis l'automatisation les fait toutes jusqu'au rendu.
 *
 * Rien n'est accéléré : les quêtes ont leur nombre de victoires calibré (~10 min d'auto-combat chacune),
 * le trajet par les portes, le combat, le retour, le rendu et les récompenses sont le vrai parcours.
 * Les observables du parcours (durée, victoires/min, XP/min, morts, potions…) vont dans e2e-report/.
 */
import { expect, test } from "@playwright/test";
import { ATTRIBUTES, BASE_CLASSES, type Attribute, type BaseClass } from "../../shared/protocol";
import { E2E_GAME_URL } from "../playwright.config";
import { RunObserver } from "./observables";
import { clickNpc, GIVER_NAME, TOWN_NAME } from "./quest-run";

/** Au niveau 1, une seule quête est proposée : seul le vættelin (modèle Poring) est à la portée d'un niveau 1. */
const LEVEL_1_QUESTS = 1;
/** Délai pour faire toutes les quêtes : ~10 min chacune plus les trajets, avec de la marge. */
const ALL_QUESTS_TIMEOUT = 45 * 60_000;
/** Attribut principal de chaque classe (celui du build du bot d'équilibrage), monté à 20 avec les 48 points de départ. */
const MAIN_ATTRIBUTE: Record<BaseClass, Attribute> = {
  guardian: "str",
  archer: "dex",
  mage: "int",
  support: "str",
  thief: "agi",
  merchant: "str",
};

// @nuit : parcours en temps réel, lancé chaque nuit (workflow Nuit), jamais sur les PR.
for (const job of BASE_CLASSES) {
  test(`un ${job} niveau 1 prend les quêtes chez Sigrún et l'automatisation les rend toutes`, { tag: "@nuit" }, async ({ page }) => {
    test.setTimeout(ALL_QUESTS_TIMEOUT + 5 * 60_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") console.log(`[navigateur] ${m.text()}`);
    });
    const observer = new RunObserver(page, `niveau-01-${job}`);

    // Nom unique : chaque exécution crée un nouveau personnage.
    const name = `E2e${Date.now().toString(36).slice(-8)}`;
    await page.goto(`/?server=${encodeURIComponent(E2E_GAME_URL)}`);
    await page.getByPlaceholder("Nom du personnage").fill(name);
    await page.locator(`.class-card[data-job="${job}"]`).click();
    await page.getByRole("button", { name: "Entrer dans le monde" }).click();

    // Apparition en ville, niveau 1.
    await expect(page.locator(".minimap .map-title")).toHaveText(TOWN_NAME, { timeout: 15_000 });
    await expect(page.locator(".label.is-self .label-name")).toHaveText(`${name} · 1`);

    // Contrat 2.7 : répartir ses 48 points dans le panneau personnage (C), comme un joueur de Ragnarok.
    // Maj + clic : +10 crans au plus, selon les points restants (attribut principal 1 → 11 → 20).
    await page.keyboard.press("c");
    const charWin = page.locator(".win-character");
    await expect(charWin.locator(".points-left")).toContainText("48 points");
    const mainRow = charWin.locator("table.stats tr").nth(ATTRIBUTES.indexOf(MAIN_ATTRIBUTE[job]));
    await mainRow.locator("button.plus").click({ modifiers: ["Shift"] });
    await expect(mainRow.locator("td").first()).toHaveText("11");
    await mainRow.locator("button.plus").click({ modifiers: ["Shift"] });
    await expect(mainRow.locator("td").first()).toHaveText("20");
    await page.keyboard.press("c");

    // Aller voir Sigrún : sa fenêtre s'ouvre à portée, le bouton de prise s'active.
    const questWin = page.locator(".win-quests");
    const take = questWin.locator(".quest-take", { hasText: "Prendre les quêtes" });
    await expect(async () => {
      if (!(await questWin.isVisible())) await clickNpc(page, GIVER_NAME);
      await expect(take).toBeEnabled({ timeout: 8_000 });
    }).toPass({ timeout: 40_000 });

    const rows = questWin.locator(".quest-row");
    await expect(rows).toHaveCount(LEVEL_1_QUESTS);
    await expect(rows.first()).toContainText("Vaincre");
    await take.click();
    observer.start();

    // L'automatisation démarre : encart « Quête du jour » actif, pas en pause.
    const tracker = page.locator(".quest-tracker");
    await expect(tracker).toBeVisible();
    await expect(tracker).not.toHaveClass(/paused/);
    await expect(tracker).toContainText("automatique");

    try {
      // Le personnage part seul, chasse, revient et rend chaque quête (fenêtre laissée ouverte).
      await expect(questWin.locator(".quest-row.claimed")).toHaveCount(LEVEL_1_QUESTS, { timeout: ALL_QUESTS_TIMEOUT });
    } finally {
      // Rapport écrit même en cas d'échec : il dit où le parcours s'est arrêté.
      const report = observer.write();
      console.log(`[observables] ${JSON.stringify({ ...report, quests: undefined })}`);
    }
    await expect(page.locator(".chat-log .chat-line", { hasText: "Quête rendue" })).toHaveCount(LEVEL_1_QUESTS);

    // Tout est rendu : retour en ville, plus de quête suivie.
    await expect(page.locator(".minimap .map-title")).toHaveText(TOWN_NAME);
    await expect(tracker).toBeHidden();
    expect(errors).toEqual([]);
  });
}
