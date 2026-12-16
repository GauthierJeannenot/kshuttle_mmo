/**
 * Forge (menu, sans PNJ) : recettes de fabrication du build actif ou de tous les builds, composants
 * possédés / requis, chance de réussite, éclats d'étoile et pierre élémentaire pour une arme forgée.
 */
import { FORGE_ELEMENT_STONES, type Element, type ItemInstance, type Recipe, type SelfState } from "../../../shared/protocol";
import { countOwned, craftChance, displayName, itemLines, missingMaterials, recipesForBuild } from "../game/inventory";
import { BUILD_LABELS, RARITY_COLORS } from "../game/labels";
import { ELEMENT_NAMES } from "../game/monster-traits";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface ForgeActions {
  craft(recipe: string, stars: number, element?: Element): void;
}

const STONE_ELEMENTS = Object.keys(FORGE_ELEMENT_STONES) as Element[];

export class ForgeWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();
  private allBuilds = false;
  /** Réglages d'arme forgée par recette : éclats et élément. */
  private readonly options = new Map<string, { stars: number; element: Element | "" }>();

  constructor(
    parent: HTMLElement,
    private readonly actions: ForgeActions,
  ) {
    this.win = new FloatingWindow(parent, "Forge", "win-forge");
  }

  open(): void {
    this.memo.reset();
    this.win.show();
  }

  update(recipes: readonly Recipe[], me: SelfState | null, inventory: readonly ItemInstance[]): void {
    if (!this.win.visible || !me) return;
    const owned = inventory.map((i) => [i.def, i.quantity]);
    if (!this.memo.changed(JSON.stringify([recipes.length, me.currency, me.level, me.build, owned, this.allBuilds, [...this.options]]))) return;

    const toggle = el("label", { className: "forge-filter" }, el("input", { type: "checkbox", checked: this.allBuilds }), " Tous les builds");
    toggle.querySelector("input")!.addEventListener("change", (e) => {
      this.allBuilds = (e.target as HTMLInputElement).checked;
      this.memo.reset();
    });

    const rows = recipesForBuild(recipes, this.allBuilds ? null : me.build).map((r) => {
      const opt = this.options.get(r.id) ?? { stars: 0, element: "" as const };
      const weapon = !!r.item.equip?.weapon && !r.slotted;
      const missing = missingMaterials(r, inventory);
      const stones = opt.element ? countOwned(inventory, FORGE_ELEMENT_STONES[opt.element]!) : 1;
      const shards = countOwned(inventory, "star_shard");
      const ready = missing.length === 0 && me.currency >= r.currency && me.level >= r.minLevel && shards >= opt.stars && stones >= 1;
      const chance = craftChance(r, opt.stars, !!opt.element);

      const mats = el(
        "small",
        { className: "forge-mats" },
        ...r.materials.map((m) => {
          const have = countOwned(inventory, m.item);
          return el("span", { className: have >= m.quantity ? "ok" : "missing" }, `${m.name} ${have}/${m.quantity} `);
        }),
        el("span", { className: me.currency >= r.currency ? "ok" : "missing" }, `${r.currency} ◉`),
      );

      const extras: HTMLElement[] = [];
      if (weapon) {
        const stars = el("select", { title: "Éclats d'étoile (ATK +5 / +10 / +40, −15 % de réussite chacun)" }) as HTMLSelectElement;
        for (let n = 0; n <= 3; n++) stars.appendChild(el("option", { value: String(n), selected: n === opt.stars }, `${n} éclat${n > 1 ? "s" : ""}`));
        stars.addEventListener("change", () => {
          this.options.set(r.id, { ...opt, stars: Number(stars.value) });
          this.memo.reset();
        });
        const element = el("select", { title: "Pierre élémentaire (−25 % de réussite)" }) as HTMLSelectElement;
        element.appendChild(el("option", { value: "", selected: !opt.element }, "Neutre"));
        for (const e of STONE_ELEMENTS) element.appendChild(el("option", { value: e, selected: opt.element === e }, ELEMENT_NAMES[e]));
        element.addEventListener("change", () => {
          this.options.set(r.id, { ...opt, element: element.value as Element | "" });
          this.memo.reset();
        });
        extras.push(stars, element);
      }

      const go = el("button", { type: "button", className: "craft-btn", disabled: !ready, title: `Réussite : ${chance} % (+1 à 10 au tirage). Un échec consomme tout.` }, `Forger · ${chance} %`);
      go.addEventListener("click", () => this.actions.craft(r.id, opt.stars, opt.element || undefined));

      const name = el("span", { className: "item-name", title: itemLines(r.item).join("\n") }, displayName(r.item));
      name.style.color = RARITY_COLORS[r.slotted ? "rare" : "common"];
      const head = el(
        "div",
        { className: "forge-head" },
        name,
        el("small", { className: r.minLevel > me.level ? "missing" : "" }, ` niv. ${r.minLevel}`),
        this.allBuilds ? el("small", { className: "inv-kind" }, r.item.equip?.builds.map((b) => BUILD_LABELS[b]).join(", ") ?? "") : "",
      );
      return el("div", { className: `forge-row${ready ? " ready" : ""}` }, head, mats, el("div", { className: "forge-opts" }, ...extras, go));
    });

    this.win.body.replaceChildren(
      el("p", { className: "hint" }, `Fabrication : les composants viennent des monstres ; la version [n] demande un composant de boss. ${me.currency} ◉.`),
      toggle,
      el("div", { className: "forge-list" }, ...(rows.length > 0 ? rows : [el("p", { className: "hint" }, "Aucune recette.")])),
    );
  }
}
