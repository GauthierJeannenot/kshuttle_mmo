/**
 * Boutique : ouverte partout, elle vend des consommables contre de la monnaie courante
 * et ne rachète rien (les monstres ne lâchent rien à revendre). Puits à monnaie du jeu.
 *
 * La monnaie courante vient des paliers de chasse (et plus tard des quêtes journalières).
 */

import type { ItemDefId, ShopOffer } from "../../../shared/protocol.ts";
import { consumableDescription, ITEMS_BY_ID } from "./items.ts";

export interface ShopEntry {
  item: ItemDefId;
  /** Prix unitaire, en monnaie courante. */
  price: number;
}

/** Articles, dans l'ordre d'affichage. */
export const SHOP: ShopEntry[] = [
  { item: "mead_sip", price: 10 },
  { item: "mead_horn", price: 40 },
  { item: "heidrun_mead", price: 90 },
  { item: "angelica_sprig", price: 1 },
  { item: "sage_infusion", price: 2 },
  { item: "urd_water", price: 1 },
  { item: "eir_elixir", price: 25 },
  // Plume de Huginn (2.25, Fly Wing, 60 zeny comme dans Ragnarok).
  { item: "huginn_feather", price: 60 },
  // Aliments d'homoncule (2.21).
  { item: "honeycomb", price: 6 },
  { item: "clay_loaf", price: 6 },
  { item: "rowan_berries", price: 6 },
  { item: "peat_ember", price: 6 },
];

export const SHOP_BY_ITEM: ReadonlyMap<ItemDefId, ShopEntry> = new Map(SHOP.map((e) => [e.item, e]));

/** Articles tels qu'envoyés au client dans `welcome`. */
export function shopOffers(): ShopOffer[] {
  return SHOP.map((e) => {
    const def = ITEMS_BY_ID.get(e.item);
    if (def?.kind !== "consumable") throw new Error(`article de boutique invalide : ${e.item}`);
    return { item: def.id, name: def.name, description: consumableDescription(def), price: e.price, minLevel: def.minLevel };
  });
}
