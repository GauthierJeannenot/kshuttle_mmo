/**
 * Quêtes journalières (touche K) : on les prend auprès de la messagère, en ville ; ensuite le
 * personnage les fait seul (aller aux monstres, les vaincre, revenir les rendre). Le bouton
 * « Rendre » reste pour rendre à la main une quête terminée, à portée de la messagère.
 */
import type { MonsterTypeId, MonsterTypeInfo, SelfState } from "../../../shared/protocol";
import { questViews, resetText } from "../game/quests";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface QuestActions {
  claim(quest: string): void;
  take(): void;
  resume(): void;
}

const STATUS_TEXT = { running: "en cours", done: "terminée", claimed: "rendue" } as const;

export class QuestWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();

  constructor(
    parent: HTMLElement,
    private readonly actions: QuestActions,
  ) {
    this.win = new FloatingWindow(parent, "Quêtes du jour", "win-quests");
  }

  open(): void {
    this.memo.reset();
    this.win.show();
  }

  update(me: SelfState | null, zoneTypes: ReadonlyMap<MonsterTypeId, MonsterTypeInfo>, nearGiver: boolean, serverNow: number | null): void {
    if (!this.win.visible || !me) return;
    const views = questViews(me.quests ?? [], zoneTypes);
    const reset = resetText(me.questsResetAt ?? 0, serverNow);
    const taken = me.questsTaken ?? false;
    const auto = me.questAuto ?? false;
    const open = views.some((q) => q.status !== "claimed");
    if (!this.memo.changed(JSON.stringify([views, nearGiver, reset, taken, auto]))) return;

    const rows = views.map((q) => {
      const fill = el("div", { className: "hunt-fill" });
      fill.style.width = `${(q.kills / q.target) * 100}%`;
      // Bouton seulement pour une quête terminée ; actif à portée de la messagère.
      let claim: HTMLElement | string = "";
      if (q.status === "done") {
        const button = el(
          "button",
          { type: "button", className: "buy-btn", disabled: !nearGiver, title: nearGiver ? "" : "À rendre à la messagère, en ville" },
          "Rendre",
        );
        button.addEventListener("click", () => this.actions.claim(q.id));
        claim = button;
      }
      return el(
        "div",
        { className: `quest-row ${q.status}` },
        el(
          "div",
          { className: "hunt-head" },
          el("span", { className: "item-name" }, `Vaincre ${q.target} × ${q.monster}`),
          el("small", {}, ` ${q.kills} / ${q.target} · ${STATUS_TEXT[q.status]}`),
        ),
        el("div", { className: "hunt-bar" }, fill),
        el("div", { className: "quest-foot" }, el("small", { className: "hunt-next" }, `Récompense : ${q.reward}`), claim),
      );
    });

    // Prise des quêtes chez la messagère ; ensuite, relance de l'automatisation si on a repris la main.
    let head: HTMLElement | null = null;
    if (!taken && open) {
      const take = el(
        "button",
        { type: "button", className: "buy-btn quest-take", disabled: !nearGiver, title: nearGiver ? "" : "À prendre auprès de la messagère, en ville" },
        "Prendre les quêtes",
      );
      take.addEventListener("click", () => this.actions.take());
      head = el("div", { className: "quest-head" }, take);
    } else if (taken && open && !auto) {
      const resume = el("button", { type: "button", className: "buy-btn quest-take" }, "Reprendre l'automatisation");
      resume.addEventListener("click", () => this.actions.resume());
      head = el("div", { className: "quest-head" }, resume);
    } else if (taken && open) {
      head = el("p", { className: "hint quest-auto-on" }, "Automatisation en cours : toute action reprend la main.");
    }

    const hint = taken
      ? "Le personnage va seul aux monstres et revient rendre chaque quête."
      : "Prenez les quêtes à la messagère, en ville : les victoires ne comptent qu'ensuite.";
    this.win.body.replaceChildren(
      ...(head ? [head] : []),
      ...(rows.length > 0 ? rows : [el("p", { className: "hint" }, "Aucune quête aujourd'hui.")]),
      el("p", { className: "hint" }, `${hint}${reset ? ` Nouvelles quêtes dans ${reset}.` : ""}`),
    );
  }
}
