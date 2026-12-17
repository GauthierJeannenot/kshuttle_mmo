/**
 * Potions et boutique, sans rendu : choix de la potion à boire, état du bouton de potion,
 * vérification locale d'un achat (le serveur reste seul juge).
 */
import type { ActiveHot, ItemInstance, ShopOffer } from "../../../shared/protocol";

/**
 * Potion à boire : parmi les consommables possédés et utilisables à ce niveau, la plus forte.
 * Le client ne connaît pas le soin exact : il se fie au niveau requis puis au prix de l'offre.
 */
export function bestPotion(inventory: readonly ItemInstance[], shop: readonly ShopOffer[], level: number): ItemInstance | null {
  let best: { item: ItemInstance; rank: [number, number] } | null = null;
  for (const item of inventory) {
    if (item.kind !== "consumable" || item.quantity <= 0) continue;
    const offer = shop.find((o) => o.item === item.def);
    const minLevel = offer?.minLevel ?? 1;
    if (minLevel > level) continue;
    const rank: [number, number] = [minLevel, offer?.price ?? 0];
    if (!best || rank[0] > best.rank[0] || (rank[0] === best.rank[0] && rank[1] > best.rank[1])) best = { item, rank };
  }
  return best?.item ?? null;
}

/** Nombre total d'unités d'une définition dans l'inventaire. */
export function countOf(inventory: readonly ItemInstance[], def: string): number {
  return inventory.filter((i) => i.def === def).reduce((n, i) => n + i.quantity, 0);
}

export interface PotionSlot {
  /** Potion qui serait bue, ou null s'il n'y en a aucune d'utilisable. */
  item: ItemInstance | null;
  count: number;
  /** Recharge restante des potions, en ms. */
  cooldownMs: number;
}

export function potionSlot(
  inventory: readonly ItemInstance[],
  shop: readonly ShopOffer[],
  level: number,
  itemCooldownUntil: number,
  serverNow: number | null,
  hots: readonly ActiveHot[] = [],
): PotionSlot {
  const item = bestPotion(inventory, shop, level);
  // Une seule potion de PV à la fois (contrat 2.15) : la case attend aussi la fin du soin de potion en cours.
  const healUntil = Math.max(0, ...hots.filter((h) => h.item).map((h) => h.until));
  const cooldownMs = serverNow === null ? 0 : Math.max(0, Math.max(itemCooldownUntil, healUntil) - serverNow);
  return { item, count: item ? countOf(inventory, item.def) : 0, cooldownMs };
}

export type BuyCheck = "ok" | "invalid" | "currency";

/** Vérification locale d'un achat, pour griser les boutons et éviter un aller-retour inutile. */
export function checkBuy(offer: ShopOffer | undefined, quantity: number, currency: number, maxQuantity: number): BuyCheck {
  if (!offer || !Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity) return "invalid";
  return offer.price * quantity <= currency ? "ok" : "currency";
}

/** Quantité maximale achetable avec `currency` (bornée à `maxQuantity`). */
export function maxAffordable(offer: ShopOffer, currency: number, maxQuantity: number): number {
  return Math.max(0, Math.min(maxQuantity, Math.floor(currency / offer.price)));
}
