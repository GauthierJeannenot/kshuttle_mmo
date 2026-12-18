/**
 * Échoppe de joueur (contrat 2.17) : logique de la fenêtre de préparation, sans DOM (testable).
 */
import { VENDING, type ItemInstance } from "../../../shared/protocol";

/** Ligne en préparation : objet choisi, quantité et prix unitaire saisis. */
export interface DraftLine {
  on: boolean;
  quantity: number;
  price: number;
}

/** Prix proposé par défaut : la valeur de référence de l'objet (au moins 1). */
export function suggestedPrice(item: ItemInstance): number {
  return Math.max(1, Math.min(VENDING.priceMax, Math.round(item.value)));
}

/** Ligne par défaut pour un objet : décochée, pile entière, prix suggéré. */
export function defaultLine(item: ItemInstance): DraftLine {
  return { on: false, quantity: item.quantity, price: suggestedPrice(item) };
}

/**
 * Lignes à envoyer dans `vend_open`, ou l'erreur à afficher. Les objets disparus de l'inventaire sont ignorés ;
 * quantités bornées à la pile.
 */
export function draftEntries(
  title: string,
  draft: ReadonlyMap<string, DraftLine>,
  inventory: readonly ItemInstance[],
): { ok: true; title: string; entries: Array<{ item: string; quantity: number; price: number }> } | { ok: false; error: string } {
  const t = title.trim();
  if (t.length === 0) return { ok: false, error: "Donnez un titre à votre enseigne." };
  if (t.length > VENDING.titleMax) return { ok: false, error: `Titre trop long (${VENDING.titleMax} caractères au plus).` };
  const entries: Array<{ item: string; quantity: number; price: number }> = [];
  for (const item of inventory) {
    const line = draft.get(item.uid);
    if (!line?.on) continue;
    const quantity = Math.floor(line.quantity);
    const price = Math.floor(line.price);
    if (!(quantity >= 1 && quantity <= item.quantity)) return { ok: false, error: `${item.name} : quantité de 1 à ${item.quantity}.` };
    if (!(price >= 1 && price <= VENDING.priceMax)) return { ok: false, error: `${item.name} : prix de 1 à ${VENDING.priceMax.toLocaleString("fr-FR")} ◉.` };
    entries.push({ item: item.uid, quantity, price });
  }
  if (entries.length === 0) return { ok: false, error: "Cochez au moins un objet à vendre." };
  if (entries.length > VENDING.slots) return { ok: false, error: `${VENDING.slots} objets au plus.` };
  return { ok: true, title: t, entries };
}

/** Quantité maximale achetable d'une ligne avec sa bourse. */
export function maxBuyable(available: number, price: number, currency: number): number {
  return Math.max(0, Math.min(available, Math.floor(currency / price)));
}

/** Monnaie au format français (1 234 567 ◉). */
export function formatCurrency(n: number): string {
  return `${n.toLocaleString("fr-FR")} ◉`;
}
