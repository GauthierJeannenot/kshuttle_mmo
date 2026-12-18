/**
 * Chariot du marchand (contrat 2.16) : deuxième sac, ouvert partout hors combat. Clic sur un objet du sac : le ranger ;
 * clic sur un objet du chariot : le sortir. Les piles passent entières, ou une unité avec Maj.
 * Sans chariot actif (compétence oubliée, autre classe), on peut seulement en sortir.
 */
import type { ItemInstance } from "../../../shared/protocol";
import { displayName, itemLines, sortInventory } from "../game/inventory";
import { ITEM_KIND_LABELS, LOCATION_LABELS, RARITY_COLORS } from "../game/labels";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface CartActions {
  put(uid: string, quantity: number): void;
  take(uid: string, quantity: number): void;
}

export class CartWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();

  constructor(
    parent: HTMLElement,
    private readonly actions: CartActions,
  ) {
    this.win = new FloatingWindow(parent, "Chariot", "win-cart");
  }

  open(): void {
    this.memo.reset();
    this.win.show();
  }

  update(inventory: readonly ItemInstance[], cart: readonly ItemInstance[], inventorySize: number, cartSize: number, inCombat: boolean): void {
    if (!this.win.visible) return;
    if (!this.memo.changed(JSON.stringify([inventory, cart, cartSize, inCombat]))) return;

    const list = (items: readonly ItemInstance[], act: (uid: string, quantity: number) => void, verb: string, enabled: boolean) =>
      sortInventory(items).map((item) => {
        const row = el(
          "button",
          {
            type: "button",
            className: "inv-item usable",
            disabled: !enabled,
            title: item.quantity > 1 ? `Clic : ${verb} la pile · Maj + clic : ${verb} une unité` : `Clic : ${verb}`,
          },
          el("span", { className: "item-name", title: itemLines(item).join("\n") }, displayName(item)),
          item.quantity > 1 ? el("span", { className: "qty" }, `×${item.quantity}`) : "",
          el("small", { className: "inv-kind" }, item.equip ? item.equip.locations.map((l) => LOCATION_LABELS[l]).join(" + ") : ITEM_KIND_LABELS[item.kind]),
        );
        row.style.borderLeftColor = RARITY_COLORS[item.rarity];
        (row.firstChild as HTMLElement).style.color = RARITY_COLORS[item.rarity];
        row.addEventListener("click", (e) => act(item.uid, e.shiftKey ? 1 : item.quantity));
        return row;
      });

    const empty = () => el("p", { className: "hint" }, "Vide.");
    const bag = list(inventory, (uid, q) => this.actions.put(uid, q), "ranger", !inCombat && cartSize > 0);
    const load = list(cart, (uid, q) => this.actions.take(uid, q), "sortir", !inCombat);
    this.win.body.replaceChildren(
      inCombat ? el("p", { className: "hint warn" }, "Impossible en combat.") : "",
      cartSize === 0 ? el("p", { className: "hint warn" }, "Pas de chariot : apprenez Chariot (marchand) pour y ranger des objets.") : "",
      el("div", { className: "storage-cols" },
        el("div", {},
          el("h3", { className: inventory.length >= inventorySize ? "full" : "" }, `Sac (${inventory.length} / ${inventorySize})`),
          el("div", { className: "inv-list" }, ...(bag.length > 0 ? bag : [empty()])),
        ),
        el("div", {},
          el("h3", { className: cart.length >= cartSize ? "full" : "" }, `Chariot (${cart.length} / ${cartSize})`),
          el("div", { className: "inv-list" }, ...(load.length > 0 ? load : [empty()])),
        ),
      ),
      el("p", { className: "hint" }, "Chaque objet rangé renforce la Roue de braise (+1 %) et la Charge du chariot. Maj + clic : une seule unité."),
    );
  }
}
