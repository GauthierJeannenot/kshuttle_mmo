/** Barre de menus (en bas à droite) : ouvre les fenêtres du joueur, boutique comprise, sans raccourci. */
import { el } from "./dom";
import type { FloatingWindow } from "./window";

export interface MenuEntry {
  label: string;
  key: string;
  win: FloatingWindow;
  open(): void;
}

export class MenuBar {
  private readonly buttons: { entry: MenuEntry; button: HTMLButtonElement; badge: HTMLSpanElement }[];

  constructor(parent: HTMLElement, entries: MenuEntry[]) {
    this.buttons = entries.map((entry) => {
      const badge = el("span", { className: "menu-badge" });
      badge.hidden = true;
      const button = el("button", { type: "button", title: `${entry.label} (${entry.key})` }, entry.label, badge);
      button.addEventListener("click", () => (entry.win.visible ? entry.win.hide() : entry.open()));
      return { entry, button, badge };
    });
    parent.appendChild(el("div", { className: "menu-bar" }, ...this.buttons.map((b) => b.button)));
  }

  /** Met en avant les fenêtres ouvertes ; `badges` : pastille par libellé (0 = aucune). */
  update(badges: Record<string, number> = {}): void {
    for (const { entry, button, badge } of this.buttons) {
      button.classList.toggle("active", entry.win.visible);
      const n = badges[entry.label] ?? 0;
      badge.hidden = n <= 0;
      badge.textContent = n > 0 ? String(n) : "";
    }
  }
}
