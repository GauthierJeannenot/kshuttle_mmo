/**
 * Réglages de l'auto-combat (clic droit sur le bouton) : deux onglets,
 * « Ordre des compétences » (glisser-déposer ou flèches) et « Monstres ».
 * Chaque modification part aussitôt au serveur (`auto_config`).
 */
import { AUTO_SKILL_SLOTS, type AutoCombatConfig, type HuntArea, type MonsterTypeId, type SkillInfo } from "../../../shared/protocol";
import { cloneConfig, moveSkill, reorderSkill, skillOrderView, toggleSkillInOrder, toggleTargetType } from "../game/autocombat";
import type { MonsterTypeInfo } from "../game/state";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

type Tab = "skills" | "monsters";

export class AutoConfigWindow {
  readonly win: FloatingWindow;
  private tab: Tab = "skills";
  private readonly memo = new Memo();
  private readonly tabBtns: Record<Tab, HTMLButtonElement>;
  private readonly content: HTMLDivElement;
  private dragFrom: number | null = null;
  private view: { config: AutoCombatConfig; skills: SkillInfo[]; types: MonsterTypeInfo[] } | null = null;

  constructor(
    parent: HTMLElement,
    private readonly apply: (config: AutoCombatConfig) => void,
  ) {
    this.win = new FloatingWindow(parent, "Réglages de l'auto-combat", "win-auto");
    const mk = (tab: Tab, label: string) => {
      const b = el("button", { type: "button", className: "tab" }, label);
      b.addEventListener("click", () => this.select(tab));
      return b;
    };
    this.tabBtns = { skills: mk("skills", "Ordre des compétences"), monsters: mk("monsters", "Monstres") };
    this.content = el("div", { className: "tab-content" });
    this.win.body.append(el("div", { className: "tabs" }, this.tabBtns.skills, this.tabBtns.monsters), this.content);
    this.select("skills");
  }

  open(tab?: Tab): void {
    if (tab) this.select(tab);
    this.memo.reset();
    this.win.show();
  }

  private select(tab: Tab): void {
    this.tab = tab;
    for (const [t, b] of Object.entries(this.tabBtns)) b.classList.toggle("active", t === tab);
    this.memo.reset();
    if (this.view) this.render();
  }

  /** `skills` : compétences actives apprises par la classe active. */
  update(config: AutoCombatConfig, skills: SkillInfo[], types: ReadonlyMap<MonsterTypeId, MonsterTypeInfo>): void {
    if (!this.win.visible) return;
    const list = [...types.values()].sort((a, b) => a.minLevel - b.minLevel);
    const sig = JSON.stringify([this.tab, config, skills.map((s) => s.id), list.map((t) => [t.id, t.minLevel, t.maxLevel])]);
    if (!this.memo.changed(sig)) return;
    this.view = { config, skills, types: list };
    this.render();
  }

  private send(mutate: (c: AutoCombatConfig) => void): void {
    if (!this.view) return;
    const c = cloneConfig(this.view.config);
    mutate(c);
    this.apply(c);
  }

  private render(): void {
    if (!this.view) return;
    this.content.replaceChildren(this.tab === "skills" ? this.renderSkills() : this.renderMonsters());
  }

  private renderSkills(): HTMLElement {
    const { config, skills } = this.view!;
    const byId = new Map(skills.map((s) => [s.id, s]));
    const rows = skillOrderView(config.skillOrder, skills.map((s) => s.id));
    const enabledCount = rows.filter((r) => r.enabled).length;
    const list = el("ol", { className: "order-list" });
    rows.forEach((row, i) => {
      const skill = byId.get(row.id)!;
      const full = !row.enabled && enabledCount >= AUTO_SKILL_SLOTS;
      const check = el("input", {
        type: "checkbox",
        checked: row.enabled,
        disabled: full,
        title: row.enabled ? "Retirer de la rotation" : full ? `Rotation pleine (${AUTO_SKILL_SLOTS} compétences au plus)` : "Ajouter à la rotation",
      });
      check.addEventListener("change", () => this.send((c) => (c.skillOrder = toggleSkillInOrder(c.skillOrder, row.id))));
      const up = el("button", { type: "button", className: "arrow", title: "Monter", disabled: !row.enabled || i === 0 }, "▲");
      const down = el("button", { type: "button", className: "arrow", title: "Descendre", disabled: !row.enabled || i >= enabledCount - 1 }, "▼");
      up.addEventListener("click", () => this.send((c) => (c.skillOrder = moveSkill(c.skillOrder, row.id, -1))));
      down.addEventListener("click", () => this.send((c) => (c.skillOrder = moveSkill(c.skillOrder, row.id, 1))));
      const li = el(
        "li",
        { className: `order-row${row.enabled ? "" : " disabled"}`, draggable: row.enabled },
        el("span", { className: "grip", title: "Glisser pour réordonner" }, row.enabled ? "⋮⋮" : ""),
        el("span", { className: "order-rank" }, row.enabled ? `${i + 1}.` : "–"),
        check,
        el("span", { className: "order-name" }, skill.name),
        up,
        down,
      );
      if (row.enabled) {
        li.addEventListener("dragstart", (e) => {
          this.dragFrom = i;
          e.dataTransfer?.setData("text/plain", row.id);
          li.classList.add("dragging");
        });
        li.addEventListener("dragend", () => li.classList.remove("dragging"));
        li.addEventListener("dragover", (e) => {
          e.preventDefault();
          li.classList.add("drop-target");
        });
        li.addEventListener("dragleave", () => li.classList.remove("drop-target"));
        li.addEventListener("drop", (e) => {
          e.preventDefault();
          const from = this.dragFrom;
          this.dragFrom = null;
          if (from === null || from === i) return;
          this.send((c) => (c.skillOrder = reorderSkill(c.skillOrder, from, i)));
        });
      }
      list.append(li);
    });

    const potionOn = el("input", { type: "checkbox", checked: config.potionBelowPct !== null });
    const potionPct = el("input", { type: "number", min: "1", max: "99", value: String(config.potionBelowPct ?? 35), disabled: config.potionBelowPct === null });
    potionOn.addEventListener("change", () => this.send((c) => (c.potionBelowPct = potionOn.checked ? Number(potionPct.value) || 35 : null)));
    potionPct.addEventListener("change", () => this.send((c) => (c.potionBelowPct = Number(potionPct.value) || 35)));
    // Repos façon Ragnarok : hors combat, s'asseoir sous ce seuil (régénération doublée) jusqu'à être plein.
    const restOn = el("input", { type: "checkbox", checked: config.restBelowPct !== null });
    const restPct = el("input", { type: "number", min: "1", max: "99", value: String(config.restBelowPct ?? 50), disabled: config.restBelowPct === null });
    restOn.addEventListener("change", () => this.send((c) => (c.restBelowPct = restOn.checked ? Number(restPct.value) || 50 : null)));
    restPct.addEventListener("change", () => this.send((c) => (c.restBelowPct = Number(restPct.value) || 50)));

    return el(
      "div",
      {},
      el(
        "p",
        { className: "hint" },
        `La première compétence prête de la liste est utilisée, l'attaque normale sinon. ${AUTO_SKILL_SLOTS} compétences au plus (${enabledCount}/${AUTO_SKILL_SLOTS}). Glissez les lignes ou utilisez les flèches.`,
      ),
      rows.length > 0 ? list : el("p", { className: "hint" }, "Aucune compétence active apprise : ouvrez les compétences (P)."),
      el("label", { className: "potion" }, potionOn, " Potion automatique sous ", potionPct, " % de PV"),
      el("label", { className: "potion", title: "Hors combat, le personnage s'assoit (régénération doublée) jusqu'à retrouver tous ses PV." }, restOn, " S'asseoir hors combat sous ", restPct, " % de PV"),
    );
  }

  private renderMonsters(): HTMLElement {
    const { config, types } = this.view!;
    const all = el("input", { type: "radio", name: "auto-targets", checked: config.targets === "all" });
    const some = el("input", { type: "radio", name: "auto-targets", checked: config.targets !== "all" });
    all.addEventListener("change", () => this.send((c) => (c.targets = "all")));
    some.addEventListener("change", () => {
      // « Seulement » sans rien coché : on part du premier type connu.
      if (types[0]) this.send((c) => (c.targets = [types[0]!.id]));
    });
    const seen = new Set(types.map((t) => t.id));
    const extra = config.targets === "all" ? [] : config.targets.filter((t) => !seen.has(t));
    const rows = [...types.map((t) => ({ id: t.id, name: t.name, levels: t.minLevel === t.maxLevel ? `Nv ${t.minLevel}` : `Nv ${t.minLevel} à ${t.maxLevel}` })), ...extra.map((id) => ({ id, name: id, levels: "absent de cette zone" }))].map(
      (t) => {
        const box = el("input", { type: "checkbox", checked: config.targets !== "all" && config.targets.includes(t.id), disabled: config.targets === "all" });
        box.addEventListener("change", () => this.send((c) => (c.targets = toggleTargetType(c.targets, t.id))));
        return el("label", { className: "monster-row" }, box, ` ${t.name} `, el("small", {}, t.levels));
      },
    );
    const hunt = config.hunt ?? { mode: "zone" };
    const mkHunt = (mode: HuntArea["mode"]) => {
      const r = el("input", { type: "radio", name: "auto-hunt", checked: hunt.mode === mode });
      r.addEventListener("change", () => this.send((c) => (c.hunt = mode === "radius" ? { mode, tiles: Number(tiles.value) || 10 } : { mode })));
      return r;
    };
    const tiles = el("input", { type: "number", min: "1", max: "30", value: String(hunt.mode === "radius" ? hunt.tiles : 10), disabled: hunt.mode !== "radius" });
    tiles.addEventListener("change", () => this.send((c) => (c.hunt = { mode: "radius", tiles: Math.min(30, Math.max(1, Math.round(Number(tiles.value) || 10))) })));
    return el(
      "div",
      {},
      el("p", { className: "chips-label" }, "Zone de chasse"),
      el("label", { className: "radio", title: "Chasse partout dans la zone." }, mkHunt("zone"), " Toute la zone"),
      el("label", { className: "radio", title: "Chasse autour de l'endroit où l'auto-combat a été lancé." }, mkHunt("radius"), " Autour du point de départ, rayon ", tiles, " tuiles"),
      el("label", { className: "radio", title: "Ne se déplace pas : attaque seulement ce qui est à portée." }, mkHunt("in_place"), " Sur place"),
      el("p", { className: "chips-label" }, "Monstres"),
      el("label", { className: "radio" }, all, " Tous les monstres de la zone"),
      el("label", { className: "radio" }, some, " Seulement les types cochés :"),
      el("div", { className: "monster-list" }, ...(rows.length > 0 ? rows : [el("p", { className: "hint" }, "Aucun monstre dans cette zone.")])),
      el("p", { className: "hint" }, "Astuce : les puces au-dessus de la barre de compétences changent cette sélection en un clic. Survoler ou cliquer un monstre en fait la cible prioritaire."),
    );
  }
}
