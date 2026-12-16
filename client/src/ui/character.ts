/**
 * Panneau personnage (touche C), façon fenêtre de statut de Ragnarok : build (`set_build`, deux par
 * rôle), six attributs du build actif avec leur coût croissant (`raise_attribute`) et stats dérivées.
 */
import { ATTRIBUTE_MAX, ATTRIBUTES, attributeCost, type Attribute, type Build, type Role, type SelfState } from "../../../shared/protocol";
import { affordableSteps } from "../game/attributes";
import { ATTRIBUTE_HINTS, ATTRIBUTE_LABELS, BUILD_HINTS, BUILD_LABELS, ROLE_BUILDS, ROLE_LABELS } from "../game/labels";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

const ROLES: Role[] = ["guardian", "striker", "support"];

export interface CharacterActions {
  raise(attribute: Attribute, amount: number): void;
  setBuild(build: Build): void;
}

/** Valeur affichée « base + bonus » (bonus négatif possible : affaiblissement). */
function withBonus(base: number, bonus: number): string {
  if (bonus === 0) return String(base);
  return `${base} ${bonus > 0 ? "+" : "−"} ${Math.abs(bonus)}`;
}

/** Nombre à la française (virgule décimale). */
function fr(n: number, digits = 1): string {
  return n.toLocaleString("fr-FR", { maximumFractionDigits: digits, minimumFractionDigits: digits === 2 ? 2 : 0 });
}

/** Lignes de stats dérivées, dans l'ordre de la fenêtre de statut de Ragnarok. */
export function derivedRows(me: SelfState): Array<[string, string, string]> {
  const d = me.derived;
  return [
    ["PV max", String(d.maxHp), "PV de base du métier × (1 + VIT / 100), plus les bonus."],
    ["ATK", `${d.atk} + ${d.weaponAtk}`, "ATK de statut (FOR, DEX, CHA) + ATK de l'arme."],
    ["MATK", `${d.matkMin} ~ ${d.matkMax}`, "Dégâts magiques et soins, selon INT."],
    ["DEF", `${d.def} + ${d.defSoft}`, "DEF dure (% de réduction, équipement) + DEF douce (VIT), soustraite."],
    ["MDEF", `${d.mdef} + ${d.mdefSoft}`, "MDEF dure (%) + MDEF douce (INT, VIT)."],
    ["Précision", String(d.hit), "HIT = niveau + DEX. Chance de toucher : 80 + HIT − FLEE de la cible (5 à 95 %)."],
    ["Esquive", `${d.flee} + ${fr(d.perfectDodge / 10)}`, "FLEE = niveau + AGI, + esquive parfaite (CHA) en %. Baisse quand plusieurs monstres attaquent."],
    ["Critique", `${fr(d.crit / 10)} %`, "Chance de coup critique de l'attaque normale (CHA) : touche toujours et ignore la DEF."],
    ["ASPD", `${d.aspd} (${fr(d.attackDelayMs / 1000, 2)} s)`, "Vitesse d'attaque (AGI, DEX) et délai entre deux attaques normales."],
    ["Incantation", `${d.castPct} %`, "Durée d'incantation par rapport à la base ; instantanée à 150 de DEX."],
  ];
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

  update(me: SelfState | null, name: string): void {
    if (!this.win.visible || !me) return;
    const sig = JSON.stringify([me.level, me.build, me.attributes, me.attributeBonus, me.derived, me.unspentPoints, me.inCombat, name]);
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

    const rows = ATTRIBUTES.map((attr) => {
      const value = me.attributes[attr];
      const atMax = value >= ATTRIBUTE_MAX;
      const cost = atMax ? null : attributeCost(value);
      const plus = el(
        "button",
        {
          type: "button",
          className: "plus",
          disabled: cost === null || cost > me.unspentPoints,
          title: cost === null ? "Maximum atteint" : `+1 pour ${cost} point${cost > 1 ? "s" : ""} (Maj : +10)`,
        },
        "+",
      );
      plus.addEventListener("click", (e) => {
        const steps = affordableSteps(value, me.unspentPoints, e.shiftKey ? 10 : 1);
        if (steps > 0) this.actions.raise(attr, steps);
      });
      return el(
        "tr",
        { title: ATTRIBUTE_HINTS[attr] },
        el("th", {}, ATTRIBUTE_LABELS[attr]),
        el("td", {}, withBonus(value, me.attributeBonus[attr])),
        el("td", { className: "assigned", title: "Points pour le cran suivant" }, cost === null ? "max" : String(cost)),
        el("td", {}, plus),
      );
    });
    const derived = derivedRows(me).map(([label, value, hint]) => el("tr", { title: hint }, el("th", {}, label), el("td", {}, value)));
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
      el("p", { className: "hint" }, "Attribut de base + bonus d'équipement et de renforts. Monter un attribut coûte plus cher à mesure qu'il grandit (2 points jusqu'à 10, puis +1 tous les 10)."),
      el("table", { className: "stats derived" }, ...derived),
    );
  }

  /** À l'ouverture, on force le rendu. */
  open(): void {
    this.memo.reset();
    this.win.show();
  }
}
