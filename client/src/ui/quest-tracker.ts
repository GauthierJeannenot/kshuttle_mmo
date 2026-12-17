/**
 * Encart « quête en cours », à droite de l'écran : quête suivie et progression. Quand on a
 * repris la main, un clic relance l'automatisation des quêtes journalières.
 */
import type { QuestTracker } from "../game/quests";
import { el } from "./dom";
import { Memo } from "./window";

export class QuestTrackerPanel {
  readonly root: HTMLElement;
  private readonly memo = new Memo();

  constructor(
    parent: HTMLElement,
    private readonly onResume: () => void,
  ) {
    this.root = el("div", { className: "quest-tracker" });
    this.root.hidden = true;
    this.root.addEventListener("click", () => {
      if (this.root.classList.contains("paused")) this.onResume();
    });
    parent.append(this.root);
  }

  update(view: QuestTracker | null): void {
    if (!this.memo.changed(JSON.stringify(view))) return;
    this.root.hidden = view === null;
    if (!view) return;
    this.root.classList.toggle("paused", !view.auto);
    this.root.classList.toggle("resting", view.resting !== null);
    this.root.title = view.resting
      ? "Automatisation en cours : assis pour récupérer, la chasse reprend à tous les PV"
      : view.auto
        ? "Automatisation en cours : toute action reprend la main"
        : "Cliquer pour reprendre l'automatisation";
    const state = view.resting
      ? `repos, PV ${view.resting.hp} / ${view.resting.maxHp} ⟳`
      : view.auto
        ? "automatique ⟳"
        : "en pause, cliquer pour reprendre ▶";
    const fill = el("div", { className: "hunt-fill" });
    fill.style.width = `${(view.kills / view.target) * 100}%`;
    this.root.replaceChildren(
      el("div", { className: "qt-title" }, "Quête du jour"),
      el("div", { className: "qt-text" }, view.text),
      el("div", { className: "hunt-bar" }, fill),
      el("small", { className: "qt-state" }, `${view.kills} / ${view.target} · ${state}`),
    );
  }
}
