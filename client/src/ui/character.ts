/**
 * Panneau personnage (touche C) : rôle (`set_role`), statistiques et répartition des points
 * (`assign_points`), avec la valeur d'un point et la part des points répartis.
 */
import type { Role, SelfState, StatName } from "../../../shared/protocol";
import { ROLE_LABELS, STAT_LABELS, STAT_ORDER } from "../game/labels";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

const ROLES: Role[] = ["guardian", "striker", "support"];

export interface CharacterActions {
  assign(stat: StatName, points: number): void;
  setRole(role: Role): void;
}

export class CharacterWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();

  constructor(
    parent: HTMLElement,
    private readonly actions: CharacterActions,
  ) {
    this.win = new FloatingWindow(parent, "Personnage", "win-character");
  }

  update(me: SelfState | null, name: string, pointValues: Partial<Record<StatName, number>>): void {
    if (!this.win.visible || !me) return;
    const sig = JSON.stringify([me.level, me.role, me.stats, me.assigned, me.unspentPoints, me.inCombat, name, pointValues]);
    if (!this.memo.changed(sig)) return;

    const roles = ROLES.map((role) => {
      const b = el(
        "button",
        {
          type: "button",
          className: `chip${role === me.role ? " on" : ""}`,
          disabled: role === me.role || me.inCombat,
          title: role === me.role ? "Rôle actif" : me.inCombat ? "Impossible en combat" : `Passer ${ROLE_LABELS[role]}`,
        },
        ROLE_LABELS[role],
      );
      b.addEventListener("click", () => this.actions.setRole(role));
      return b;
    });

    const rows = STAT_ORDER.map((stat) => {
      const per = pointValues[stat];
      const plus = el(
        "button",
        { type: "button", className: "plus", disabled: me.unspentPoints <= 0, title: `${per !== undefined ? `+${per} ${STAT_LABELS[stat]} par point · ` : ""}+1 (Maj : +5)` },
        "+",
      );
      plus.addEventListener("click", (e) => this.actions.assign(stat, Math.min(me.unspentPoints, e.shiftKey ? 5 : 1)));
      const assigned = me.assigned[stat];
      return el(
        "tr",
        {},
        el("th", {}, STAT_LABELS[stat]),
        el("td", {}, String(me.stats[stat])),
        el("td", { className: "assigned", title: "Points répartis" }, assigned > 0 ? `${assigned} pt` : ""),
        el("td", {}, plus),
      );
    });
    this.win.body.replaceChildren(
      el("p", { className: "char-head" }, `${name} · ${ROLE_LABELS[me.role]} · niveau ${me.level}`),
      el("div", { className: "role-choice" }, el("span", { className: "chips-label" }, "Rôle :"), ...roles),
      me.inCombat ? el("p", { className: "hint" }, "Changement de rôle impossible en combat.") : "",
      el(
        "p",
        { className: me.unspentPoints > 0 ? "points-left" : "hint" },
        me.unspentPoints > 0 ? `${me.unspentPoints} point${me.unspentPoints > 1 ? "s" : ""} à répartir` : "Aucun point à répartir (vous en gagnez à chaque niveau).",
      ),
      el("table", { className: "stats" }, ...rows),
      el("p", { className: "hint" }, "Valeurs totales (niveau, points, équipement et renforts). Survolez + pour la valeur d'un point."),
    );
  }

  /** À l'ouverture, on force le rendu. */
  open(): void {
    this.memo.reset();
    this.win.show();
  }
}
