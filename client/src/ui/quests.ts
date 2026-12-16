/**
 * Quêtes journalières (touche K) : progression visible partout ; on rend une quête terminée
 * auprès du donneur de quêtes, en ville (bouton actif seulement à portée).
 */
import type { MonsterTypeId, MonsterTypeInfo, SelfState } from "../../../shared/protocol";
import { questViews, resetText } from "../game/quests";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface QuestActions {
  claim(quest: string): void;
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
    if (!this.memo.changed(JSON.stringify([views, nearGiver, reset]))) return;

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

    this.win.body.replaceChildren(
      ...(rows.length > 0 ? rows : [el("p", { className: "hint" }, "Aucune quête aujourd'hui.")]),
      el(
        "p",
        { className: "hint" },
        `Les victoires comptent partout ; rendez les quêtes terminées à la messagère, en ville.${reset ? ` Nouvelles quêtes dans ${reset}.` : ""}`,
      ),
    );
  }
}
