/**
 * Fenêtre des compétences (touche P), façon fenêtre de compétences de Ragnarok (contrat 2.10) : l'arbre de la
 * classe de départ et, pour une évolution, son arbre propre. Un point par niveau de métier ; « + » monte une
 * compétence d'un niveau (`learn_skill`), « Remettre à zéro » rend les points d'un arbre (`reset_skills`).
 */
import { baseClassOf, type SelfState, type SkillInfo, type SkillTree, type TreeState } from "../../../shared/protocol";
import { JOB_LABELS } from "../game/labels";
import { learnedLevel, levelInfo } from "../game/skills";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface SkillTreeActions {
  learn(skill: string): void;
  reset(tree: SkillTree): void;
}

/** Prérequis manquants d'une compétence, en texte (« Flèche de frêne 5 »), vide s'ils sont remplis. */
export function missingRequirements(skill: SkillInfo, me: Pick<SelfState, "skills">, skills: readonly SkillInfo[]): string[] {
  return skill.requires
    .filter((r) => learnedLevel(me, r.skill, skills) < r.level)
    .map((r) => `${skills.find((s) => s.id === r.skill)?.name ?? r.skill} ${r.level}`);
}

export class SkillTreeWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();

  constructor(
    parent: HTMLElement,
    private readonly actions: SkillTreeActions,
  ) {
    this.win = new FloatingWindow(parent, "Compétences", "win-skills");
  }

  open(): void {
    this.memo.reset();
    this.win.show();
  }

  update(me: SelfState | null, skills: readonly SkillInfo[]): void {
    if (!this.win.visible || !me) return;
    if (!this.memo.changed(JSON.stringify([me.job, me.jobLevel, me.skills, me.inCombat, skills.length]))) return;
    const trees: Array<[SkillTree, string, TreeState]> = [["base", baseClassOf(me.job), me.skills.base]];
    if (me.skills.evolution) trees.push(["evolution", me.job, me.skills.evolution]);
    this.win.body.replaceChildren(
      el("p", { className: "hint" }, `${JOB_LABELS[me.job]} · métier ${me.jobLevel}. Un point par niveau de métier ; les compétences passives agissent dès qu'elles sont apprises.`),
      ...trees.map(([tree, job, state]) => this.renderTree(me, skills, tree, job, state)),
    );
  }

  private renderTree(me: SelfState, skills: readonly SkillInfo[], tree: SkillTree, job: string, state: TreeState): HTMLElement {
    const reset = el(
      "button",
      { type: "button", className: "small", disabled: me.inCombat || Object.keys(state.levels).length === 0, title: me.inCombat ? "Impossible en combat" : "Rend tous les points de cet arbre (gratuit)" },
      "Remettre à zéro",
    );
    reset.addEventListener("click", () => this.actions.reset(tree));
    const rows = skills
      .filter((s) => s.tree === job)
      .map((skill) => {
        const level = state.levels[skill.id] ?? 0;
        const missing = missingRequirements(skill, me, skills);
        const max = level >= skill.maxLevel;
        const plus = el(
          "button",
          {
            type: "button",
            className: "plus",
            disabled: max || state.points <= 0 || missing.length > 0,
            title: max ? "Niveau maximal" : missing.length > 0 ? `Prérequis : ${missing.join(", ")}` : state.points <= 0 ? "Plus de point dans cet arbre" : `Niveau ${level + 1} : ${levelInfo(skill, level + 1).description}`,
          },
          "+",
        );
        plus.addEventListener("click", () => this.actions.learn(skill.id));
        const info = levelInfo(skill, level);
        const kind = skill.target === "passive" ? "passive" : skill.target === "enemy" ? "attaque" : skill.target === "ally" ? "allié" : "sur soi";
        return el(
          "tr",
          { className: level > 0 ? "learned" : missing.length > 0 ? "locked" : "", title: info.description },
          el("th", {}, skill.name, el("small", { className: "inv-kind" }, ` ${kind}`)),
          el("td", {}, `${level} / ${skill.maxLevel}`),
          el("td", {}, plus),
          el("td", { className: "hint" }, missing.length > 0 ? `Requiert ${missing.join(", ")}` : level > 0 ? info.description : `Niv. 1 : ${info.description}`),
        );
      });
    return el(
      "section",
      { className: "skill-tree" },
      el("h3", {}, `${tree === "base" ? "Arbre de départ" : "Arbre d'évolution"} · ${JOB_LABELS[job as keyof typeof JOB_LABELS]} · `, el("span", { className: state.points > 0 ? "points-left" : "" }, `${state.points} point${state.points > 1 ? "s" : ""}`), " ", reset),
      el("table", { className: "stats skills" }, ...rows),
    );
  }
}
