/**
 * Panneau personnage (touche C), façon fenêtre de statut de Ragnarok : la classe du personnage et son évolution
 * (contrat 2.20 : une seule classe, évolution définitive par `evolve`), les trois builds (`set_build`), six
 * attributs du build actif avec leur coût croissant (`raise_attribute`, `reset_attributes`) et stats dérivées.
 */
import { ATTRIBUTE_MAX, ATTRIBUTES, attributeCost, BUILD_SLOTS, EVOLUTION_BASE, EVOLUTION_MIN_LEVEL, isEvolution, MAX_JOB_LEVEL, type Attribute, type BaseClass, type Evolution, type ReferenceBuildInfo, type SelfState } from "../../../shared/protocol";
import { affordableSteps } from "../game/attributes";
import { ATTRIBUTE_HINTS, ATTRIBUTE_LABELS, CLASS_EVOLUTIONS, JOB_HINTS, JOB_LABELS, jobTitle } from "../game/labels";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface CharacterActions {
  raise(attribute: Attribute, amount: number): void;
  setBuild(build: number): void;
  resetAttributes(): void;
  evolve(job: Evolution): void;
  /** Build conseillé (2.25). */
  applyReferenceBuild(id: string): void;
}

/** Builds conseillés pour cette classe : ceux de son évolution, ou des deux évolutions de sa classe de départ (2.25). */
export function referenceBuildsFor(builds: readonly ReferenceBuildInfo[], job: SelfState["job"]): ReferenceBuildInfo[] {
  return builds.filter((b) => b.job === job || EVOLUTION_BASE[b.job] === job);
}

/**
 * Évolution possible (2.20) : `none` = déjà évolué ; `ready` = classe de départ au métier max et niveau
 * suffisant ; `locked` = pas encore.
 */
export function evolutionState(me: Pick<SelfState, "job" | "jobs" | "level">): "none" | "ready" | "locked" {
  if (isEvolution(me.job)) return "none";
  return (me.jobs[me.job] ?? 0) >= MAX_JOB_LEVEL && me.level >= EVOLUTION_MIN_LEVEL ? "ready" : "locked";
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
    ["ATK", `${d.atk} + ${d.weaponAtk}${d.offhandAtk !== undefined ? ` / ${d.offhandAtk}` : ""}`, d.offhandAtk !== undefined ? "ATK de statut (FOR, DEX, CHA) + ATK de l'arme de la main droite / de la main gauche." : "ATK de statut (FOR, DEX, CHA) + ATK de l'arme."],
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

  update(me: SelfState | null, name: string, referenceBuilds: readonly ReferenceBuildInfo[] = []): void {
    if (!this.win.visible || !me) return;
    const sig = JSON.stringify([me.level, me.job, me.jobs, me.build, me.attributes, me.attributeBonus, me.derived, me.unspentPoints, me.inCombat, name, referenceBuilds.length]);
    if (!this.memo.changed(sig)) return;

    // Évolution (définitive) : les deux choix de la classe de départ, actifs au métier max et au niveau requis.
    const evo = evolutionState(me);
    const evolutions =
      evo === "none"
        ? []
        : CLASS_EVOLUTIONS[me.job as BaseClass].map((job) => {
            const b = el(
              "button",
              {
                type: "button",
                className: `chip${evo === "ready" ? " evolve" : ""}`,
                disabled: evo !== "ready" || me.inCombat,
                title: `${JOB_HINTS[job]}\n${
                  evo === "ready"
                    ? me.inCombat
                      ? "Impossible en combat"
                      : "Clic : évoluer, DÉFINITIVEMENT (métier 1, chaque build garde ses attributs et son arbre de départ)"
                    : `Évolution au métier ${MAX_JOB_LEVEL} et au niveau ${EVOLUTION_MIN_LEVEL}`
                }`,
              },
              `↑ ${JOB_LABELS[job]}`,
            );
            b.addEventListener("click", () => {
              if (window.confirm(`Évoluer en ${JOB_LABELS[job]} ? Ce choix est définitif.`)) this.actions.evolve(job);
            });
            return b;
          });

    // Trois builds enregistrés : attributs, compétences, barres et équipement propres.
    const builds = Array.from({ length: BUILD_SLOTS }, (_, i) => {
      const active = me.build === i;
      const b = el(
        "button",
        {
          type: "button",
          className: `chip${active ? " on" : ""}`,
          disabled: active || me.inCombat,
          title: active ? "Build actif" : me.inCombat ? "Impossible en combat" : "Clic : passer à ce build (attributs, compétences, barres et équipement propres)",
        },
        `Build ${i + 1}`,
      );
      b.addEventListener("click", () => this.actions.setBuild(i));
      return b;
    });
    const reset = el(
      "button",
      {
        type: "button",
        className: "chip",
        disabled: me.inCombat,
        title: me.inCombat ? "Impossible en combat" : "Rendre tous les points d'attributs de ce build (gratuit)",
      },
      "Remettre les attributs à zéro",
    );
    reset.addEventListener("click", () => this.actions.resetAttributes());

    // Build conseillé (2.25) : barres types de l'évolution, appliquées aux points libres du build actif.
    const advised = referenceBuildsFor(referenceBuilds, me.job).map((b) => {
      const btn = el(
        "button",
        {
          type: "button",
          className: "chip",
          disabled: me.inCombat,
          title: `${b.label}\n${
            me.inCombat
              ? "Impossible en combat"
              : "Clic : dépenser les points libres de ce build (attributs et compétences) selon ce modèle et remplir la barre d'auto-combat. Rien n'est remis à zéro, tout reste modifiable."
          }${isEvolution(me.job) ? "" : "\nAvant l'évolution, seule la partie de l'arbre de départ s'applique."}`,
        },
        `★ ${JOB_LABELS[b.job]}`,
      );
      btn.addEventListener("click", () => this.actions.applyReferenceBuild(b.id));
      return btn;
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
      el("p", { className: "char-head" }, `${name} · ${jobTitle(me.job)} · niveau ${me.level} · métier ${me.jobLevel}`),
      el("p", { className: "hint" }, JOB_HINTS[me.job]),
      evolutions.length > 0 ? el("p", { className: "chips-label" }, `Évolution (définitive, au métier ${MAX_JOB_LEVEL} et au niveau ${EVOLUTION_MIN_LEVEL}) :`) : "",
      evolutions.length > 0 ? el("div", { className: "role-choice" }, ...evolutions) : "",
      el("p", { className: "chips-label" }, "Builds :"),
      el("div", { className: "role-choice" }, ...builds, reset),
      me.inCombat ? el("p", { className: "hint" }, "Changement de build impossible en combat.") : "",
      advised.length > 0 ? el("p", { className: "chips-label", title: "Barres types sur lesquelles le jeu est équilibré." }, "Build conseillé :") : "",
      advised.length > 0 ? el("div", { className: "role-choice" }, ...advised) : "",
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
