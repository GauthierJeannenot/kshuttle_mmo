/** Outils communs aux parcours de quêtes du jour (niveaux 1, 10 et 20). */
import { expect, type Page } from "@playwright/test";

export const TOWN_NAME = "Askheimr, le Foyer du frêne";
export const GIVER_NAME = "Sigrún, la messagère";

/** Clique sur le corps d'un PNJ, juste sous son étiquette (ancrée au-dessus de sa tête). */
export async function clickNpc(page: Page, name: string): Promise<void> {
  const label = page.locator(".label-npc").filter({ has: page.locator(".label-name", { hasText: name }) });
  await expect(label).toBeVisible();
  const box = (await label.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 12);
}
