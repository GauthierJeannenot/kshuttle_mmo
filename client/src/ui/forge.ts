/**
 * Forge (menu, sans PNJ) : recettes de fabrication de la classe active ou de toutes les classes, composants
 * possédés / requis, chance de réussite, éclats d'étoile et pierre élémentaire pour une arme forgée.
 */
import { FORGE_ELEMENT_STONES, FORGE_RANKING, SMITH_SAFE_REFINE_BONUS, type Element, type ItemInstance, type Recipe, type SelfState, type SkillInfo } from "../../../shared/protocol";
import { countOwned, craftChance, displayName, itemLines, jobsText, missingMaterials, recipesForJob } from "../game/inventory";
import { RARITY_COLORS } from "../game/labels";
import { learnedLevel } from "../game/skills";
import { ELEMENT_NAMES } from "../game/monster-traits";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface ForgeActions {
  craft(recipe: string, stars: number, element?: Element): void;
  /** Demande le classement des forgerons (2.16). */
  ranking(): void;
}

/** Classement des forgerons reçu du serveur (2.16). */
export interface ForgeRankingView {
  entries: ReadonlyArray<{ name: string; points: number }>;
  points: number;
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
    this.actions.ranking();
  }

  update(
    recipes: readonly Recipe[],
    me: SelfState | null,
    inventory: readonly ItemInstance[],
    ranking: ForgeRankingView | null = null,
    skills: readonly SkillInfo[] = [],
  ): void {
    if (!this.win.visible || !me) return;
    const owned = inventory.map((i) => [i.def, i.quantity]);
    if (!this.memo.changed(JSON.stringify([recipes.length, me.currency, me.level, me.job, owned, this.allBuilds, [...this.options], ranking, me.skills]))) return;

    const toggle = el("label", { className: "forge-filter" }, el("input", { type: "checkbox", checked: this.allBuilds }), " Toutes les classes");
    toggle.querySelector("input")!.addEventListener("change", (e) => {
      this.allBuilds = (e.target as HTMLInputElement).checked;
      this.memo.reset();
    });

    const rows = recipesForJob(recipes, this.allBuilds ? null : me.job, skills).map((r) => {
      const opt = this.options.get(r.id) ?? { stars: 0, element: "" as const };
      const weapon = !!r.item.equip?.weapon && !r.slotted;
      const missing = missingMaterials(r, inventory);
      const stones = opt.element ? countOwned(inventory, FORGE_ELEMENT_STONES[opt.element]!) : 1;
      const shards = countOwned(inventory, "star_shard");
      // Potion (2.19) : compétence de la classe active exigée (Préparation).
      const skillName = r.requires ? (skills.find((s) => s.id === r.requires!.skill)?.name ?? r.requires.skill) : "";
      const unlocked = !r.requires || learnedLevel(me, r.requires.skill) >= r.requires.level;
      const ready = unlocked && missing.length === 0 && me.currency >= r.currency && me.level >= r.minLevel && shards >= opt.stars && stones >= 1;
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

      const verb = r.requires ? "Préparer" : "Forger";
      const go = el("button", { type: "button", className: "craft-btn", disabled: !ready, title: `Réussite : ${chance} % (+1 à 10 au tirage). Un échec consomme tout.` }, `${verb} · ${chance} %`);
      go.addEventListener("click", () => this.actions.craft(r.id, opt.stars, opt.element || undefined));

      const name = el("span", { className: "item-name", title: itemLines(r.item).join("\n") }, displayName(r.item));
      name.style.color = RARITY_COLORS[r.slotted ? "rare" : "common"];
      const head = el(
        "div",
        { className: "forge-head" },
        name,
        r.requires
          ? el("small", { className: unlocked ? "" : "missing" }, ` ${skillName} ${r.requires.level}`)
          : el("small", { className: r.minLevel > me.level ? "missing" : "" }, ` niv. ${r.minLevel}`),
        this.allBuilds ? el("small", { className: "inv-kind" }, r.item.equip ? jobsText(r.item.equip.jobs) : r.requires ? "Alchimiste" : "") : "",
      );
      return el("div", { className: `forge-row${ready ? " ready" : ""}` }, head, mats, el("div", { className: "forge-opts" }, ...extras, go));
    });

    this.win.body.replaceChildren(
      el("p", { className: "hint" }, `Fabrication : les composants viennent des monstres ; la version [n] demande un composant de boss. ${me.currency} ◉.`),
      me.job === "smith"
        ? el("p", { className: "hint" }, `Forgeron : meilleure réussite, ${SMITH_SAFE_REFINE_BONUS} palier de raffinage sûr en plus, et des points au classement.`)
        : "",
      toggle,
      el("div", { className: "forge-list" }, ...(rows.length > 0 ? rows : [el("p", { className: "hint" }, "Aucune recette.")])),
      this.rankingView(ranking),
    );
  }

  /** Classement des forgerons (2.16) : les meilleurs donnent de l'ATK aux armes qui portent leur nom. */
  private rankingView(ranking: ForgeRankingView | null): HTMLElement {
    const refresh = el("button", { type: "button", className: "small" }, "Actualiser");
    refresh.addEventListener("click", () => this.actions.ranking());
    const rows = (ranking?.entries ?? []).map((e, i) => el("li", {}, `${i + 1}. ${e.name}`, el("small", { className: "inv-kind" }, ` ${e.points} pts`)));
    return el(
      "div",
      { className: "forge-ranking" },
      el("h3", {}, "Classement des forgerons ", refresh),
      el(
        "p",
        { className: "hint" },
        `Points avec le Forgeron : objet de niveau 1, 2 ou 3 = ${FORGE_RANKING.craftPoints.join(", ")} ; +10 réussi = ${FORGE_RANKING.refineMaxPoints}. ` +
          `Les ${FORGE_RANKING.size} premiers donnent +${FORGE_RANKING.atkBonus} ATK aux armes à leur nom.` +
          (ranking ? ` Vos points : ${ranking.points}.` : ""),
      ),
      rows.length > 0 ? el("ol", { className: "forge-ranking-list" }, ...rows) : el("p", { className: "hint" }, ranking ? "Aucun forgeron classé." : "Chargement…"),
    );
  }
}
