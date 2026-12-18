/**
 * Échoppe de joueur (contrat 2.17).
 * - `VendingWindow` (menu, touche N) : préparer puis ouvrir sa propre échoppe, sur place ; une fois ouverte,
 *   voir ce qui reste, les ventes (même faites hors ligne) et la fermer.
 * - `VendShopWindow` : l'échoppe d'un autre joueur, ouverte en cliquant sur son enseigne.
 */
import { VENDING, type EntityId, type ItemInstance, type SelfState, type VendingEntry } from "../../../shared/protocol";
import { displayName, itemLines, sortInventory } from "../game/inventory";
import { RARITY_COLORS } from "../game/labels";
import { defaultLine, draftEntries, formatCurrency, maxBuyable, type DraftLine } from "../game/vending";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface VendingActions {
  open(title: string, entries: Array<{ item: string; quantity: number; price: number }>): void;
  close(): void;
}

function itemCell(item: ItemInstance): HTMLElement {
  const name = el("span", { className: "item-name", title: itemLines(item).join("\n") }, displayName(item));
  name.style.color = RARITY_COLORS[item.rarity];
  return name;
}

function numberInput(value: number, min: number, max: number, onInput: (v: number) => void): HTMLInputElement {
  const input = el("input", { type: "number", min: String(min), max: String(max), step: "1", value: String(value) });
  input.addEventListener("input", () => onInput(Number(input.value)));
  return input;
}

export class VendingWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();
  private title = "";
  private readonly draft = new Map<string, DraftLine>();
  private error = "";

  constructor(
    parent: HTMLElement,
    private readonly actions: VendingActions,
  ) {
    this.win = new FloatingWindow(parent, "Échoppe", "win-vending");
  }

  open(): void {
    this.memo.reset();
    this.error = "";
    this.win.show();
  }

  update(me: SelfState | null, inventory: readonly ItemInstance[], name: string): void {
    if (!this.win.visible || !me) return;
    if (!this.memo.changed(JSON.stringify([me.vending ?? null, me.vending ? null : inventory, me.inCombat, this.error]))) return;
    if (me.vending) this.renderOpen(me.vending);
    else this.renderSetup(inventory, me.inCombat, name);
  }

  private renderOpen(v: NonNullable<SelfState["vending"]>): void {
    const rows = v.entries.map((e) =>
      el("tr", {}, el("td", {}, itemCell(e.item)), el("td", { className: "num" }, `×${e.item.quantity}`), el("td", { className: "num" }, formatCurrency(e.price))),
    );
    const sales = [...v.sales].reverse().map((s) =>
      el("div", {}, `${new Date(s.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · ${s.buyer} : ${s.quantity} × ${s.name} (${formatCurrency(s.quantity * s.price)})`),
    );
    const close = el("button", { type: "button", className: "primary" }, "Fermer l'échoppe");
    close.addEventListener("click", () => this.actions.close());
    this.win.setTitle(`Échoppe : ${v.title}`);
    this.win.body.replaceChildren(
      el("p", { className: "hint" }, "Votre échoppe est ouverte. Vous restez assis ; elle reste ouverte si vous vous déconnectez, mais les monstres peuvent vous attaquer."),
      el("table", { className: "vend-table" }, el("tr", {}, el("th", {}, "En vente"), el("th", { className: "num" }, "Reste"), el("th", { className: "num" }, "Prix")), ...rows),
      el("h3", {}, `Ventes (total ${formatCurrency(v.earned)})`),
      el("div", { className: "vend-sales" }, ...(sales.length > 0 ? sales : [el("p", { className: "hint" }, "Aucune vente pour l'instant.")])),
      el("div", { className: "vend-row-actions" }, close),
    );
  }

  private renderSetup(inventory: readonly ItemInstance[], inCombat: boolean, name: string): void {
    this.win.setTitle("Échoppe");
    if (this.title === "") this.title = `Échoppe de ${name}`;
    // Brouillon : les objets disparus sont oubliés, les nouveaux arrivent décochés.
    for (const uid of [...this.draft.keys()]) if (!inventory.some((i) => i.uid === uid)) this.draft.delete(uid);
    const count = () => [...this.draft.values()].filter((l) => l.on).length;
    const counter = el("span", { className: "hint" });
    const refreshCount = () => (counter.textContent = `${count()} / ${VENDING.slots} objets choisis`);

    const rows = sortInventory(inventory).map((item) => {
      let line = this.draft.get(item.uid);
      if (!line) this.draft.set(item.uid, (line = defaultLine(item)));
      const l = line;
      if (l.quantity > item.quantity) l.quantity = item.quantity;
      const check = el("input", { type: "checkbox", checked: l.on });
      check.addEventListener("change", () => {
        if (check.checked && count() >= VENDING.slots) {
          check.checked = false;
          return;
        }
        l.on = check.checked;
        refreshCount();
      });
      return el(
        "tr",
        {},
        el("td", {}, check),
        el("td", {}, itemCell(item), item.quantity > 1 ? ` ×${item.quantity}` : ""),
        el("td", { className: "num" }, item.quantity > 1 ? numberInput(l.quantity, 1, item.quantity, (v) => (l.quantity = v)) : "1"),
        el("td", { className: "num" }, numberInput(l.price, 1, VENDING.priceMax, (v) => (l.price = v))),
      );
    });

    const title = el("input", { type: "text", maxLength: VENDING.titleMax, value: this.title, placeholder: "Titre de l'enseigne" });
    title.addEventListener("input", () => (this.title = title.value));
    const openBtn = el("button", { type: "button", className: "primary", disabled: inCombat }, "Ouvrir ici");
    openBtn.addEventListener("click", () => {
      const r = draftEntries(this.title, this.draft, inventory);
      if (!r.ok) {
        this.error = r.error;
        this.memo.reset();
        return;
      }
      this.error = "";
      this.actions.open(r.title, r.entries);
    });
    refreshCount();
    this.win.body.replaceChildren(
      el("p", { className: "hint" }, `Choisissez jusqu'à ${VENDING.slots} objets du sac et leur prix unitaire. Sans taxe : vous touchez tout. Ouverture hors combat, loin des PNJ, portes et autres échoppes.`),
      el("label", {}, "Enseigne : ", title),
      inventory.length > 0
        ? el("table", { className: "vend-table" }, el("tr", {}, el("th", {}, ""), el("th", {}, "Objet"), el("th", { className: "num" }, "Quantité"), el("th", { className: "num" }, "Prix (◉)")), ...rows)
        : el("p", { className: "hint" }, "Votre sac est vide."),
      el("div", { className: "vend-row-actions" }, openBtn, counter),
      this.error ? el("p", { className: "hint warn" }, this.error) : "",
      inCombat ? el("p", { className: "hint warn" }, "Impossible en combat.") : "",
    );
  }
}

export interface VendShopActions {
  buy(vendor: EntityId, item: string, quantity: number, price: number): void;
}

export class VendShopWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();
  private readonly wanted = new Map<string, number>();

  constructor(
    parent: HTMLElement,
    private readonly actions: VendShopActions,
  ) {
    this.win = new FloatingWindow(parent, "Échoppe", "win-vend-shop");
  }

  open(): void {
    this.memo.reset();
    this.win.show();
  }

  update(shop: { vendor: EntityId; title: string; entries: VendingEntry[] } | null, vendorName: string, currency: number): void {
    if (!this.win.visible) return;
    if (!shop) {
      this.win.hide();
      return;
    }
    if (!this.memo.changed(JSON.stringify([shop, currency]))) return;
    this.win.setTitle(`${shop.title} · ${vendorName}`);
    const rows = shop.entries.map((e) => {
      const max = maxBuyable(e.item.quantity, e.price, currency);
      const q = Math.max(1, Math.min(this.wanted.get(e.item.uid) ?? 1, e.item.quantity));
      const total = el("span", {}, formatCurrency(q * e.price));
      const buy = el("button", { type: "button", className: "buy-btn", disabled: max < 1 }, "Acheter");
      const input = numberInput(q, 1, e.item.quantity, (v) => {
        this.wanted.set(e.item.uid, v);
        total.textContent = formatCurrency(Math.max(0, Math.floor(v)) * e.price);
        buy.disabled = !(v >= 1 && v <= max);
      });
      buy.addEventListener("click", () => this.actions.buy(shop.vendor, e.item.uid, Math.floor(Number(input.value)), e.price));
      return el(
        "tr",
        {},
        el("td", {}, itemCell(e.item)),
        el("td", { className: "num" }, `×${e.item.quantity}`),
        el("td", { className: "num" }, formatCurrency(e.price)),
        el("td", { className: "num" }, e.item.quantity > 1 ? input : "1"),
        el("td", { className: "num" }, total),
        el("td", {}, buy),
      );
    });
    this.win.body.replaceChildren(
      el("p", { className: "shop-purse" }, `Votre bourse : ${formatCurrency(currency)}`),
      el(
        "table",
        { className: "vend-table" },
        el("tr", {}, el("th", {}, "Objet"), el("th", { className: "num" }, "Dispo"), el("th", { className: "num" }, "Prix"), el("th", { className: "num" }, "Qté"), el("th", { className: "num" }, "Total"), el("th", {}, "")),
        ...rows,
      ),
      el("p", { className: "hint" }, `Survolez un objet pour sa fiche. Restez à ${VENDING.range} cases du vendeur.`),
    );
  }
}
