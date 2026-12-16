/**
 * Panneau personnage (touche C) : build (`set_build`, deux par rôle), statistiques et répartition
 * des points du build actif (`assign_points`), avec la valeur d'un point et la part des points répartis.
 */
import type { Build, Role, SelfState, StatName } from "../../../shared/protocol";
import { BUILD_HINTS, BUILD_LABELS, ROLE_BUILDS, ROLE_LABELS, STAT_LABELS, STAT_ORDER } from "../game/labels";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

const ROLES: Role[] = ["guardian", "striker", "support"];

export interface CharacterActions {
  assign(stat: StatName, points: number): void;
  setBuild(build: Build): void;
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
    const sig = JSON.stringify([me.level, me.build, me.stats, me.assigned, me.unspentPoints, me.inCombat, name, pointValues]);
    if (!this.memo.changed(sig)) return;

    // Un rang par rôle, ses deux builds en puces.
    const roles = ROLES.map((role) => {
      const chips = ROLE_BUILDS[role].map((build) => {
        const active = build === me.build;
        const b = el(
          "button",
          {
            type: "button",
            className: `chip${active ? " on" : ""}`,
            disabled: active || me.inCombat,
            title: `${BUILD_HINTS[build]}\n${active ? "Build actif" : me.inCombat ? "Impossible en combat" : "Clic : changer de build (points, compétences et équipement propres)"}`,
          },
          BUILD_LABELS[build],
        );
        b.addEventListener("click", () => this.actions.setBuild(build));
        return b;
      });
      return el("div", { className: "role-choice" }, el("span", { className: "chips-label" }, `${ROLE_LABELS[role]} :`), ...chips);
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
      el("p", { className: "char-head" }, `${name} · ${ROLE_LABELS[me.role]} · ${BUILD_LABELS[me.build]} · niveau ${me.level}`),
      el("p", { className: "hint" }, BUILD_HINTS[me.build]),
      ...roles,
      me.inCombat ? el("p", { className: "hint" }, "Changement de build impossible en combat.") : "",
      el(
        "p",
        { className: me.unspentPoints > 0 ? "points-left" : "hint" },
        me.unspentPoints > 0 ? `${me.unspentPoints} point${me.unspentPoints > 1 ? "s" : ""} à répartir` : "Aucun point à répartir (chaque build en gagne à chaque niveau).",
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
