/**
 * Coffre : s'ouvre en parlant au gardien du coffre (en ville). Clic sur un objet du sac : le déposer ;
 * clic sur un objet du coffre : le reprendre. Les piles passent entières, ou une unité avec Maj.
 */
import type { ItemInstance } from "../../../shared/protocol";
import { displayName, itemLines, sortInventory } from "../game/inventory";
import { ITEM_KIND_LABELS, LOCATION_LABELS, RARITY_COLORS } from "../game/labels";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface StorageActions {
  deposit(uid: string, quantity: number): void;
  withdraw(uid: string, quantity: number): void;
}

export class StorageWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();

  constructor(
    parent: HTMLElement,
    private readonly actions: StorageActions,
  ) {
    this.win = new FloatingWindow(parent, "Coffre", "win-storage");
  }

  open(): void {
    this.memo.reset();
    this.win.show();
  }

  update(inventory: readonly ItemInstance[], storage: readonly ItemInstance[], inventorySize: number, storageSize: number, near: boolean): void {
    if (!this.win.visible) return;
    if (!this.memo.changed(JSON.stringify([inventory, storage, near]))) return;

    const list = (items: readonly ItemInstance[], act: (uid: string, quantity: number) => void, verb: string) =>
      sortInventory(items).map((item) => {
        const row = el(
          "button",
          {
            type: "button",
            className: "inv-item usable",
            disabled: !near,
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
    const bag = list(inventory, (uid, q) => this.actions.deposit(uid, q), "déposer");
    const chest = list(storage, (uid, q) => this.actions.withdraw(uid, q), "reprendre");
    this.win.body.replaceChildren(
      near ? "" : el("p", { className: "hint warn" }, "Approchez-vous de la gardienne du coffre pour déposer ou reprendre."),
      el("div", { className: "storage-cols" },
        el("div", {},
          el("h3", { className: inventory.length >= inventorySize ? "full" : "" }, `Sac (${inventory.length} / ${inventorySize})`),
          el("div", { className: "inv-list" }, ...(bag.length > 0 ? bag : [empty()])),
        ),
        el("div", {},
          el("h3", { className: storage.length >= storageSize ? "full" : "" }, `Coffre (${storage.length} / ${storageSize})`),
          el("div", { className: "inv-list" }, ...(chest.length > 0 ? chest : [empty()])),
        ),
      ),
      el("p", { className: "hint" }, "L'équipement porté reste sur vous. Maj + clic : une seule unité d'une pile."),
    );
  }
}
