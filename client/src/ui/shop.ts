/** Boutique (touche B) : ouverte partout, vend les potions contre de la monnaie courante. */
import { LIMITS, type ItemInstance, type SelfState, type ShopOffer } from "../../../shared/protocol";
import { countOf, maxAffordable } from "../game/potions";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface ShopActions {
  buy(item: string, quantity: number): void;
}

/** Quantités proposées en un clic. */
const QUANTITIES = [1, 10];

export class ShopWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();

  constructor(
    parent: HTMLElement,
    private readonly actions: ShopActions,
  ) {
    this.win = new FloatingWindow(parent, "Boutique", "win-shop");
  }

  open(): void {
    this.memo.reset();
    this.win.show();
  }

  update(shop: readonly ShopOffer[], me: SelfState | null, inventory: readonly ItemInstance[]): void {
    if (!this.win.visible || !me) return;
    const owned = shop.map((o) => countOf(inventory, o.item));
    if (!this.memo.changed(JSON.stringify([shop, me.currency, me.level, owned]))) return;

    const rows = shop.map((offer, i) => {
      const max = maxAffordable(offer, me.currency, LIMITS.buyMax);
      const buttons = QUANTITIES.map((q) => {
        const b = el("button", { type: "button", className: "buy-btn", disabled: q > max, title: `${q * offer.price} ◉` }, `×${q}`);
        b.addEventListener("click", () => this.actions.buy(offer.item, q));
        return b;
      });
      const locked = offer.minLevel > me.level;
      return el(
        "div",
        { className: `shop-row${locked ? " locked" : ""}` },
        el(
          "div",
          { className: "shop-info" },
          el("span", { className: "item-name" }, offer.name),
          el("small", { className: "shop-desc" }, offer.description),
          el("small", { className: "shop-owned" }, `Possédé : ${owned[i]}`),
        ),
        el("span", { className: "shop-price" }, `${offer.price} ◉`),
        el("div", { className: "shop-buy" }, ...buttons),
      );
    });

    this.win.body.replaceChildren(
      el("p", { className: "shop-purse" }, `Votre bourse : ${me.currency} ◉`),
      ...(rows.length > 0 ? rows : [el("p", { className: "hint" }, "Rien à vendre pour l'instant.")]),
      el("p", { className: "hint" }, "La boutique ne rachète rien. La monnaie se gagne avec les paliers de chasse."),
    );
  }
}
