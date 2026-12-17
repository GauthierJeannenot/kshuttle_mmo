/** Tableau de chasse (touche J) : paliers de chasse des monstres de la zone. */
import type { HuntProgress, MonsterTypeId, MonsterTypeInfo } from "../../../shared/protocol";
import { huntView, rewardText } from "../game/hunts";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

function growthText(t: MonsterTypeInfo | undefined): string {
  if (!t || t.hunt.cycleGrowth <= 1) return "";
  return ` Chaque nouveau cycle est ${Math.round((t.hunt.cycleGrowth - 1) * 100)} % plus long.`;
}

export class HuntWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();

  constructor(parent: HTMLElement) {
    this.win = new FloatingWindow(parent, "Tableau de chasse", "win-hunts");
  }

  open(): void {
    this.memo.reset();
    this.win.show();
  }

  update(types: ReadonlyMap<MonsterTypeId, MonsterTypeInfo>, hunts: Record<MonsterTypeId, HuntProgress> | undefined): void {
    if (!this.win.visible) return;
    const list = [...types.values()].filter((t) => !t.escort).sort((a, b) => a.minLevel - b.minLevel || a.name.localeCompare(b.name, "fr"));
    if (!this.memo.changed(JSON.stringify([list, hunts ?? {}]))) return;

    const rows = list.map((t) => {
      const v = huntView(t.hunt, hunts?.[t.id]);
      const marks = v.thresholds.map((k, i) => {
        const mark = el("span", {
          className: `hunt-mark${v.kills >= k ? " done" : ""}`,
          title: `${k} victoires : ${rewardText(t.hunt.tiers[i]!.reward)}`,
        });
        mark.style.left = `${(k / v.cycleLength) * 100}%`;
        return mark;
      });
      const fill = el("div", { className: "hunt-fill" });
      fill.style.width = `${Math.min(1, v.kills / v.cycleLength) * 100}%`;
      return el(
        "div",
        { className: "hunt-row" },
        el(
          "div",
          { className: "hunt-head" },
          el("span", { className: "item-name" }, t.name),
          el("small", {}, ` cycle ${v.cycles + 1} · ${v.kills} / ${v.cycleLength}`),
        ),
        el("div", { className: "hunt-bar" }, fill, ...marks),
        el("small", { className: "hunt-next" }, v.next ? `Prochain palier à ${v.next.kills} : ${rewardText(v.next.reward)}` : ""),
      );
    });

    this.win.body.replaceChildren(
      ...(rows.length > 0 ? rows : [el("p", { className: "hint" }, "Aucun monstre dans cette zone.")]),
      el("p", { className: "hint" }, `Chaque victoire sur un monstre que vous avez attribué compte.${growthText(list[0])}`),
    );
  }
}
