/** Panneau personnage (touche C) : statistiques et répartition des points (`assign_points`). */
import type { SelfState, StatName } from "../../../shared/protocol";
import { ROLE_LABELS, STAT_LABELS, STAT_ORDER } from "../game/labels";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export class CharacterWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();

  constructor(
    parent: HTMLElement,
    private readonly assign: (stat: StatName, points: number) => void,
  ) {
    this.win = new FloatingWindow(parent, "Personnage", "win-character");
  }

  update(me: SelfState | null, name: string): void {
    if (!this.win.visible || !me) return;
    if (!this.memo.changed(JSON.stringify([me.level, me.role, me.stats, me.unspentPoints, name]))) return;
    const rows = STAT_ORDER.map((stat) => {
      const plus = el("button", { type: "button", className: "plus", disabled: me.unspentPoints <= 0, title: "+1 (Maj : +5)" }, "+");
      plus.addEventListener("click", (e) => this.assign(stat, Math.min(me.unspentPoints, e.shiftKey ? 5 : 1)));
      return el("tr", {}, el("th", {}, STAT_LABELS[stat]), el("td", {}, String(me.stats[stat])), el("td", {}, plus));
    });
    this.win.body.replaceChildren(
      el("p", { className: "char-head" }, `${name} · ${ROLE_LABELS[me.role]} · niveau ${me.level}`),
      el(
        "p",
        { className: me.unspentPoints > 0 ? "points-left" : "hint" },
        me.unspentPoints > 0 ? `${me.unspentPoints} point${me.unspentPoints > 1 ? "s" : ""} à répartir` : "Aucun point à répartir (vous en gagnez à chaque niveau).",
      ),
      el("table", { className: "stats" }, ...rows),
      el("p", { className: "hint" }, "Valeurs totales (niveau, points et équipement)."),
    );
  }

  /** À l'ouverture, on force le rendu. */
  open(): void {
    this.memo.reset();
    this.win.show();
  }
}
