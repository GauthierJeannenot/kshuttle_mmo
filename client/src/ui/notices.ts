/** Notifications passagères : butin, montée de niveau, refus du serveur. */
import type { Notice } from "../game/state";
import { RARITY_COLORS } from "../game/labels";
import { el } from "./dom";
import { Memo } from "./window";

export class NoticeArea {
  private readonly root: HTMLDivElement;
  private readonly memo = new Memo();

  constructor(parent: HTMLElement) {
    this.root = el("div", { className: "notices" });
    parent.appendChild(this.root);
  }

  update(notices: readonly Notice[]): void {
    if (!this.memo.changed(notices.map((n) => n.id).join(","))) return;
    this.root.replaceChildren(...notices.map((n) => this.render(n)));
  }

  private render(n: Notice): HTMLElement {
    const box = el("div", { className: `notice notice-${n.kind}` });
    if (n.kind === "loot" && n.items) {
      box.append("Butin : ");
      n.items.forEach((item, i) => {
        if (i > 0) box.append(", ");
        const name = el("span", { className: "item-name" }, item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name);
        name.style.color = RARITY_COLORS[item.rarity];
        box.append(name);
      });
    } else {
      box.textContent = n.text;
    }
    return box;
  }
}
