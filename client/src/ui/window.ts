/** Fenêtre flottante simple (panneau personnage, inventaire, configuration de l'auto-combat). */
import { el } from "./dom";

export class FloatingWindow {
  readonly root: HTMLDivElement;
  readonly body: HTMLDivElement;
  private readonly titleEl: HTMLSpanElement;
  onClose: (() => void) | null = null;

  constructor(parent: HTMLElement, title: string, className = "") {
    this.titleEl = el("span", {}, title);
    const close = el("button", { type: "button", className: "win-close", title: "Fermer (Échap)" }, "×");
    close.addEventListener("click", () => this.hide());
    this.body = el("div", { className: "win-body" });
    this.root = el("div", { className: `win ${className}` }, el("div", { className: "win-title" }, this.titleEl, close), this.body);
    this.root.hidden = true;
    // Les clics dans une fenêtre ne doivent pas atteindre la scène.
    this.root.addEventListener("contextmenu", (e) => e.preventDefault());
    parent.appendChild(this.root);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  setTitle(title: string): void {
    this.titleEl.textContent = title;
  }

  show(): void {
    this.root.hidden = false;
  }

  hide(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.onClose?.();
  }

  toggle(): void {
    if (this.visible) this.hide();
    else this.show();
  }
}

/** Petit utilitaire : ne reconstruit un bloc que si sa signature a changé. */
export class Memo {
  private last: string | null = null;
  changed(signature: string): boolean {
    if (signature === this.last) return false;
    this.last = signature;
    return true;
  }
  reset(): void {
    this.last = null;
  }
}
