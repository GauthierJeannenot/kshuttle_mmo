/**
 * Bout en bout, dans un vrai navigateur : l'itémisation façon Ragnarok (contrat 2.9) vue par un nouveau joueur.
 * Dix emplacements d'équipement, arme de départ portée et raffinable, forge ouverte depuis le menu
 * (sans PNJ) avec ses recettes, composants manquants signalés.
 */
import { expect, test } from "@playwright/test";
import { E2E_GAME_URL } from "../playwright.config";

test("un nouveau joueur voit ses dix emplacements, son arme de départ et les recettes de la forge", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  const name = `It${Date.now().toString(36).slice(-8)}`;
  await page.goto(`/?server=${encodeURIComponent(E2E_GAME_URL)}`);
  await page.getByPlaceholder("Nom du personnage").fill(name);
  await page.getByRole("button", { name: "Entrer dans le monde" }).click();
  await expect(page.locator(".label.is-self .label-name")).toHaveText(`${name} · 1`, { timeout: 15_000 });

  // Inventaire : dix emplacements, l'arme de départ portée, raffinable sans risque (+1).
  await page.keyboard.press("i");
  const inv = page.locator(".win-inventory");
  await expect(inv.locator(".equip-slot")).toHaveCount(10);
  const weapon = inv.locator(".equip-slot", { has: page.locator("small", { hasText: /^Arme$/ }) });
  await expect(weapon.locator(".item-name")).not.toHaveText("—");
  // Sans métal, le raffinage est grisé.
  await expect(weapon.locator(".inv-act", { hasText: "+1" })).toBeDisabled();
  await page.keyboard.press("i");

  // Forge depuis la barre de menus : recettes du métier, composants manquants, bouton grisé.
  await page.locator(".menu-bar button", { hasText: "Forge" }).click();
  const forge = page.locator(".win-forge");
  await expect(forge.locator(".forge-row").first()).toBeVisible();
  expect(await forge.locator(".forge-row").count()).toBeGreaterThan(5);
  await expect(forge.locator(".forge-row").first().locator(".craft-btn")).toBeDisabled();
  await expect(forge.locator(".forge-row").first().locator(".forge-mats .missing").first()).toBeVisible();
  // Toutes les classes : plus de recettes.
  const own = await forge.locator(".forge-row").count();
  await forge.locator(".forge-filter input").check();
  await expect.poll(() => forge.locator(".forge-row").count()).toBeGreaterThan(own);

  expect(errors).toEqual([]);
});
