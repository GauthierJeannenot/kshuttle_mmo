/**
 * Panneau personnage (touche C), façon fenêtre de statut de Ragnarok : classes (contrat 2.11 : six classes de
 * départ, deux évolutions chacune, `set_job` et `evolve`), six attributs de la classe active avec leur coût
 * croissant (`raise_attribute`) et stats dérivées.
 */
import { ATTRIBUTE_MAX, ATTRIBUTES, attributeCost, EVOLUTION_MIN_LEVEL, MAX_JOB_LEVEL, type Attribute, type Evolution, type Job, type SelfState } from "../../../shared/protocol";
import { affordableSteps } from "../game/attributes";
import { ATTRIBUTE_HINTS, ATTRIBUTE_LABELS, BASE_CLASS_ORDER, CLASS_EVOLUTIONS, JOB_HINTS, JOB_LABELS, jobTitle } from "../game/labels";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface CharacterActions {
  raise(attribute: Attribute, amount: number): void;
  setJob(job: Job): void;
  evolve(job: Evolution): void;
}

/** État d'une classe pour le joueur : active, jouable, à débloquer par évolution, ou verrouillée. */
export function jobChoice(me: Pick<SelfState, "job" | "jobs" | "level">, job: Job, base: Job): "active" | "playable" | "evolve" | "locked" {
  if (me.job === job) return "active";
  if (job === base || me.jobs[job] !== undefined) return "playable";
  return (me.jobs[base] ?? 0) >= MAX_JOB_LEVEL && me.level >= EVOLUTION_MIN_LEVEL ? "evolve" : "locked";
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
    const sig = JSON.stringify([me.level, me.job, me.jobs, me.attributes, me.attributeBonus, me.derived, me.unspentPoints, me.inCombat, name]);
    if (!this.memo.changed(sig)) return;

    // Un rang par classe de départ, suivie de ses deux évolutions.
    const classes = BASE_CLASS_ORDER.map((base) => {
      const chips = [base, ...CLASS_EVOLUTIONS[base]].map((job) => {
        const choice = jobChoice(me, job, base);
        const level = me.jobs[job];
        const why =
          choice === "active"
            ? "Classe active"
            : me.inCombat && choice !== "locked"
              ? "Impossible en combat"
              : choice === "playable"
                ? "Clic : jouer cette classe (points, compétences et équipement propres)"
                : choice === "evolve"
                  ? "Clic : évoluer (métier 1, nouvelle copie de l'arbre de départ à 40 points)"
                  : `Évolution au métier ${MAX_JOB_LEVEL} de ${JOB_LABELS[base]}, niveau ${EVOLUTION_MIN_LEVEL}`;
        const b = el(
          "button",
          {
            type: "button",
            className: `chip${choice === "active" ? " on" : ""}${choice === "evolve" ? " evolve" : ""}`,
            disabled: choice === "active" || choice === "locked" || me.inCombat,
            title: `${JOB_HINTS[job]}\n${why}`,
          },
          choice === "evolve" ? `↑ ${JOB_LABELS[job]}` : JOB_LABELS[job],
          level !== undefined ? el("small", {}, ` ${level}`) : "",
        );
        b.addEventListener("click", () => (choice === "evolve" ? this.actions.evolve(job as Evolution) : this.actions.setJob(job)));
        return b;
      });
      return el("div", { className: "role-choice" }, ...chips);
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
      el("p", { className: "chips-label" }, `Classes (niveau de métier ; évolution au métier ${MAX_JOB_LEVEL} et au niveau ${EVOLUTION_MIN_LEVEL}) :`),
      ...classes,
      me.inCombat ? el("p", { className: "hint" }, "Changement de classe impossible en combat.") : "",
      el(
        "p",
        { className: me.unspentPoints > 0 ? "points-left" : "hint" },
        me.unspentPoints > 0 ? `${me.unspentPoints} point${me.unspentPoints > 1 ? "s" : ""} à répartir` : "Aucun point à répartir (chaque classe en gagne à chaque niveau).",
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
