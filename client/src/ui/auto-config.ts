/**
 * Automatismes : trois onglets, « Compétences » (ordre de la barre et du soutien, repos), « Monstres »
 * (cibles de l'auto-combat) et « Potions » (potion de PV et soin des états automatiques, actifs même sans
 * auto-combat). Clic droit sur le bouton auto ou sur la case de potion (H).
 * Chaque modification part aussitôt au serveur (`auto_config`).
 */
import { AUTO_SKILL_SLOTS, CURABLE_AILMENTS, FLY_WING_AUTO, SUPPORT_SKILL_SLOTS, type AutoCombatConfig, type HuntArea, type MonsterTypeId, type SkillInfo } from "../../../shared/protocol";
import { cloneConfig, moveSkill, reorderSkill, skillOrderView, toggleSkillInOrder, toggleTargetType } from "../game/autocombat";
import type { MonsterTypeInfo } from "../game/state";
import { AILMENT_NAME } from "../game/labels";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export type AutoConfigTab = "skills" | "monsters" | "potions";
type Tab = AutoConfigTab;

export class AutoConfigWindow {
  readonly win: FloatingWindow;
  private tab: Tab = "skills";
  private readonly memo = new Memo();
  private readonly tabBtns: Record<Tab, HTMLButtonElement>;
  private readonly content: HTMLDivElement;
  private dragFrom: { key: "skillOrder" | "supportOrder"; index: number } | null = null;
  private view: { config: AutoCombatConfig; skills: SkillInfo[]; types: MonsterTypeInfo[] } | null = null;

  constructor(
    parent: HTMLElement,
    private readonly apply: (config: AutoCombatConfig) => void,
  ) {
    this.win = new FloatingWindow(parent, "Automatismes", "win-auto");
    const mk = (tab: Tab, label: string) => {
      const b = el("button", { type: "button", className: "tab" }, label);
      b.addEventListener("click", () => this.select(tab));
      return b;
    };
    this.tabBtns = { skills: mk("skills", "Compétences"), monsters: mk("monsters", "Monstres"), potions: mk("potions", "Potions") };
    this.content = el("div", { className: "tab-content" });
    this.win.body.append(el("div", { className: "tabs" }, this.tabBtns.skills, this.tabBtns.monsters, this.tabBtns.potions), this.content);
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
    const list = [...types.values()].filter((t) => !t.mvp && !t.escort).sort((a, b) => a.minLevel - b.minLevel);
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
    this.content.replaceChildren(this.tab === "skills" ? this.renderSkills() : this.tab === "potions" ? this.renderPotions() : this.renderMonsters());
  }

  private renderSkills(): HTMLElement {
    const { config, skills } = this.view!;
    const bar = this.orderList("skillOrder", skills.filter((s) => !s.support), AUTO_SKILL_SLOTS);
    const support = this.orderList("supportOrder", skills.filter((s) => s.support), SUPPORT_SKILL_SLOTS);

    // Repos façon Ragnarok : hors combat, s'asseoir sous ce seuil (régénération doublée) jusqu'à être plein.
    const restOn = el("input", { type: "checkbox", checked: config.restBelowPct !== null });
    const restPct = el("input", { type: "number", min: "1", max: "99", value: String(config.restBelowPct ?? 50), disabled: config.restBelowPct === null });
    restOn.addEventListener("change", () => this.send((c) => (c.restBelowPct = restOn.checked ? Number(restPct.value) || 50 : null)));
    restPct.addEventListener("change", () => this.send((c) => (c.restBelowPct = Number(restPct.value) || 50)));

    return el(
      "div",
      {},
      el("h4", {}, `Barre de compétences (${bar.count}/${AUTO_SKILL_SLOTS}, touches 1 à ${AUTO_SKILL_SLOTS})`),
      el(
        "p",
        { className: "hint" },
        "Seules les compétences de la barre se lancent, à la main comme en auto. En auto, la première prête de la barre est utilisée, l'attaque normale sinon. Glissez les lignes ou utilisez les flèches.",
      ),
      bar.rows > 0 ? bar.list : el("p", { className: "hint" }, "Aucune compétence active apprise : ouvrez les compétences (P)."),
      el("h4", {}, `Liste de soutien (${support.count}/${SUPPORT_SKILL_SLOTS}, touche ${AUTO_SKILL_SLOTS + 1})`),
      el(
        "p",
        { className: "hint" },
        "Le bouton de soutien lance ces renforts à la suite. En auto, chaque renfort est relancé dès qu'il expire, en combat comme hors combat.",
      ),
      support.rows > 0 ? support.list : el("p", { className: "hint" }, "Aucun renfort appris."),
      el("label", { className: "potion", title: "Hors combat, le personnage s'assoit (régénération doublée) jusqu'à retrouver tous ses PV." }, restOn, " S'asseoir hors combat sous ", restPct, " % de PV (auto)"),
    );
  }

  /** Potions automatiques : actives en jeu manuel comme en auto-combat. */
  private renderPotions(): HTMLElement {
    const { config } = this.view!;
    const potionOn = el("input", { type: "checkbox", checked: config.potionBelowPct !== null });
    const potionPct = el("input", { type: "number", min: "0", max: "100", value: String(config.potionBelowPct ?? 35), disabled: config.potionBelowPct === null });
    const pctValue = (): number => (potionPct.value.trim() !== "" && Number.isFinite(Number(potionPct.value)) ? Number(potionPct.value) : 35);
    potionOn.addEventListener("change", () => this.send((c) => (c.potionBelowPct = potionOn.checked ? pctValue() : null)));
    potionPct.addEventListener("change", () => this.send((c) => (c.potionBelowPct = pctValue())));

    // Potions de renfort (2.19) : reboire la potion de vitesse d'attaque quand elle expire.
    const buffBox = el("input", { type: "checkbox", checked: !!config.buffPotions });
    buffBox.addEventListener("change", () => this.send((c) => (buffBox.checked ? (c.buffPotions = true) : delete c.buffPotions)));
    const buffPotions = el("label", { className: "potion" }, buffBox, " Reboire seul la potion de vitesse d'attaque");

    // Soin automatique des états (contrat 2.12) : une case par état soignable.
    const cures = CURABLE_AILMENTS.map((a) => {
      const box = el("input", { type: "checkbox", checked: (config.cureAilments ?? []).includes(a) });
      box.addEventListener("change", () =>
        this.send((c) => {
          const rest = (c.cureAilments ?? []).filter((x) => x !== a);
          c.cureAilments = box.checked ? [...rest, a] : rest;
        }),
      );
      return el("label", { className: "potion" }, box, ` ${AILMENT_NAME[a]}`);
    });

    return el(
      "div",
      {},
      el("p", { className: "hint" }, "Ces réglages agissent tout le temps, que vous jouiez à la main ou en auto-combat."),
      el("h4", {}, "Potion de soin"),
      el("label", { className: "potion" }, potionOn, " Boire seul sous ", potionPct, " % de PV"),
      el("p", { className: "hint" }, "Dès que les PV passent sous le seuil, en combat comme hors combat : boit l'hydromel le plus fort du sac que votre niveau permet. 0 % = jamais, 100 % = dès le moindre PV perdu."),
      el("h4", {}, "Potion de renfort"),
      buffPotions,
      el("p", { className: "hint" }, "Quand votre potion de vitesse d'attaque expire, boit la plus forte du sac que votre niveau permet. Les huiles d'arme restent à la main : leur élément dépend du monstre."),
      el("h4", {}, "Soigner seul ces états"),
      el("p", { className: "hint" }, "En combat comme hors combat, boit la potion d'état la moins chère du sac qui soigne un état coché (boutique : herbes, infusions, eau d'Urd, élixir)."),
      el("div", { className: "cure-list" }, ...cures),
    );
  }

  /** Liste ordonnable (barre ou liste de soutien) : cochées d'abord, dans l'ordre, puis les autres. */
  private orderList(key: "skillOrder" | "supportOrder", skills: SkillInfo[], slots: number): { list: HTMLElement; rows: number; count: number } {
    const config = this.view!.config;
    const byId = new Map(skills.map((s) => [s.id, s]));
    const rows = skillOrderView(config[key], skills.map((s) => s.id));
    const enabledCount = rows.filter((r) => r.enabled).length;
    const list = el("ol", { className: "order-list" });
    rows.forEach((row, i) => {
      const skill = byId.get(row.id)!;
      const full = !row.enabled && enabledCount >= slots;
      const check = el("input", {
        type: "checkbox",
        checked: row.enabled,
        disabled: full,
        title: row.enabled ? "Retirer" : full ? `Pleine (${slots} au plus)` : "Ajouter",
      });
      check.addEventListener("change", () => this.send((c) => (c[key] = toggleSkillInOrder(c[key], row.id, slots))));
      const up = el("button", { type: "button", className: "arrow", title: "Monter", disabled: !row.enabled || i === 0 }, "▲");
      const down = el("button", { type: "button", className: "arrow", title: "Descendre", disabled: !row.enabled || i >= enabledCount - 1 }, "▼");
      up.addEventListener("click", () => this.send((c) => (c[key] = moveSkill(c[key], row.id, -1))));
      down.addEventListener("click", () => this.send((c) => (c[key] = moveSkill(c[key], row.id, 1))));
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
          this.dragFrom = { key, index: i };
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
          if (!from || from.key !== key || from.index === i) return;
          this.send((c) => (c[key] = reorderSkill(c[key], from.index, i)));
        });
      }
      list.append(li);
    });
    return { list, rows: rows.length, count: enabledCount };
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
    // Automatismes tirés de Ragnarok 3 (2.25) : riposte, failles, Plume de Huginn.
    const retaliate = el("input", { type: "checkbox", checked: config.retaliate !== false });
    retaliate.addEventListener("change", () => this.send((c) => (retaliate.checked ? delete c.retaliate : (c.retaliate = false))));
    const rifts = el("input", { type: "checkbox", checked: config.joinRifts !== false });
    rifts.addEventListener("change", () => this.send((c) => (rifts.checked ? delete c.joinRifts : (c.joinRifts = false))));
    const flyOn = el("input", { type: "checkbox", checked: !!config.flyWingAfterSec, disabled: hunt.mode !== "zone" });
    const flySec = el("input", {
      type: "number",
      min: String(FLY_WING_AUTO.min),
      max: String(FLY_WING_AUTO.max),
      value: String(config.flyWingAfterSec ?? FLY_WING_AUTO.default),
      disabled: !config.flyWingAfterSec || hunt.mode !== "zone",
    });
    const flyValue = () => Math.min(FLY_WING_AUTO.max, Math.max(FLY_WING_AUTO.min, Math.round(Number(flySec.value) || FLY_WING_AUTO.default)));
    flyOn.addEventListener("change", () => this.send((c) => (flyOn.checked ? (c.flyWingAfterSec = flyValue()) : delete c.flyWingAfterSec)));
    flySec.addEventListener("change", () => this.send((c) => (c.flyWingAfterSec = flyValue())));
    const mkBoss = (mode: AutoCombatConfig["bosses"]) => {
      const r = el("input", { type: "radio", name: "auto-bosses", checked: config.bosses === mode });
      r.addEventListener("change", () => this.send((c) => (c.bosses = mode)));
      return r;
    };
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
      el("p", { className: "chips-label" }, "Boss de zone"),
      el("label", { className: "radio", title: "L'auto-combat ignore le boss et ses serviteurs, sauf s'ils vous attaquent." }, mkBoss("avoid"), " Ne pas attaquer le boss"),
      el("label", { className: "radio", title: "Quand le boss est à portée, l'auto-combat n'attaque que lui. Il ne part pas le chercher." }, mkBoss("focus"), " N'attaquer que le boss quand il est à portée"),
      el("p", { className: "chips-label" }, "Automatismes"),
      el(
        "label",
        { className: "potion", title: "Quand un monstre vous attaque, en jeu manuel sans ordre en cours ou en auto « sur place », le personnage le frappe (et revient ensuite à sa place en mode sur place)." },
        retaliate,
        " Riposter quand un monstre m'attaque",
      ),
      el(
        "label",
        { className: "potion", title: "Quand une faille s'ouvre dans votre zone, l'auto-combat y va et vide ses vagues, puis reprend sa chasse." },
        rifts,
        " Rejoindre les failles",
      ),
      el(
        "label",
        { className: "potion", title: `Seulement en chasse « toute la zone » : sans monstre à ${FLY_WING_AUTO.sightTiles} tuiles depuis ce délai, utilise une Plume de Huginn du sac (boutique).` },
        flyOn,
        " Plume de Huginn après ",
        flySec,
        " s sans monstre proche",
      ),
      el("p", { className: "hint" }, "Astuce : les puces au-dessus de la barre de compétences changent cette sélection en un clic. Survoler ou cliquer un monstre en fait la cible prioritaire."),
    );
  }
}
