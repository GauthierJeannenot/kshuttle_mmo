/**
 * Barre de combat : bouton d'auto-combat, barre de compétences 1 à 5 (la seule d'où l'on lance une compétence,
 * à la main comme en auto), bouton de soutien (6 : toute la liste de renforts), et sélection des monstres de
 * l'auto-combat en un clic (puces des types de la zone).
 */
import { monsterTraitsText } from "../game/monster-traits";
import type { AutoCombatConfig, MonsterTypeId } from "../../../shared/protocol";
import { isTargetSelected } from "../game/autocombat";
import type { PotionSlot } from "../game/potions";
import type { SkillSlot, SupportSlot } from "../game/skills";
import { formatCooldown, levelInfo } from "../game/skills";
import type { MonsterTypeInfo } from "../../../shared/protocol";
import { el } from "./dom";
import { Memo } from "./window";

export interface CombatBarActions {
  useSlot(key: number): void;
  useSupport(): void;
  toggleAuto(): void;
  openAutoConfig(): void;
  /** Ouvre l'onglet « Potions » des automatismes (clic droit sur la case de potion). */
  openPotionConfig(): void;
  toggleTarget(type: MonsterTypeId): void;
  targetAll(): void;
  drinkPotion(): void;
}

const TARGET_TEXT: Record<"self" | "enemy" | "ally" | "passive", string> = { self: "sur soi", enemy: "sur un monstre", ally: "sur un allié", passive: "passive" };

interface SlotEls {
  root: HTMLButtonElement;
  shade: HTMLDivElement;
  timer: HTMLSpanElement;
}

export class CombatBar {
  private readonly chips: HTMLDivElement;
  private readonly slotsRow: HTMLDivElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly potion: SlotEls & { count: HTMLSpanElement; name: HTMLSpanElement };
  private readonly support: { root: HTMLButtonElement; count: HTMLSpanElement };
  private readonly supportMemo = new Memo();
  private readonly potionMemo = new Memo();
  private potionCooldownTotal = 0;
  private lastPotionCooldown = 0;
  private slotEls: SlotEls[] = [];
  private readonly slotsMemo = new Memo();
  private readonly chipsMemo = new Memo();
  private readonly autoMemo = new Memo();
  private readonly flashUntil = new Map<number, number>();

  constructor(
    parent: HTMLElement,
    private readonly actions: CombatBarActions,
  ) {
    this.chips = el("div", { className: "target-chips" });
    this.autoBtn = el("button", { type: "button", className: "auto-btn", title: "Clic : activer/couper (X) · clic droit : réglages" });
    this.autoBtn.addEventListener("click", () => actions.toggleAuto());
    this.autoBtn.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      actions.openAutoConfig();
    });
    this.slotsRow = el("div", { className: "skill-slots" });
    const shade = el("div", { className: "slot-shade" });
    const timer = el("span", { className: "slot-timer" });
    const count = el("span", { className: "slot-count" });
    const name = el("span", { className: "slot-name" });
    const root = el("button", { type: "button", className: "skill-slot potion-slot" }, el("span", { className: "slot-key" }, "H"), name, count, shade, timer);
    root.addEventListener("click", () => actions.drinkPotion());
    root.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      actions.openPotionConfig();
    });
    this.potion = { root, shade, timer, count, name };
    const supportCount = el("span", { className: "slot-count" });
    const supportRoot = el(
      "button",
      { type: "button", className: "skill-slot support-slot" },
      el("span", { className: "slot-key" }, "6"),
      el("span", { className: "slot-name" }, "Soutien"),
      supportCount,
    );
    supportRoot.addEventListener("click", () => actions.useSupport());
    supportRoot.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      actions.openAutoConfig();
    });
    this.support = { root: supportRoot, count: supportCount };
    parent.appendChild(
      el("div", { className: "combat-bar" }, this.chips, el("div", { className: "skill-row" }, this.autoBtn, this.slotsRow, supportRoot, root)),
    );
  }

  /** Signale visuellement un emplacement (refus local : verrouillé, en recharge…). */
  flash(key: number, now: number): void {
    this.flashUntil.set(key, now + 350);
  }

  update(view: {
    slots: SkillSlot[];
    support: SupportSlot;
    autoEnabled: boolean;
    autoPending: boolean;
    config: AutoCombatConfig;
    monsterTypes: ReadonlyMap<MonsterTypeId, MonsterTypeInfo>;
    potion: PotionSlot;
    now: number;
  }): void {
    this.updatePotion(view.potion);
    this.updateSupport(view.support);
    this.autoBtn.classList.toggle("on", view.autoEnabled);
    this.autoBtn.classList.toggle("pending", view.autoPending);
    if (this.autoMemo.changed(String(view.autoEnabled))) {
      this.autoBtn.replaceChildren(el("span", { className: "auto-label" }, "Auto"), el("span", { className: "auto-state" }, view.autoEnabled ? "activé" : "coupé"));
    }

    const sig = JSON.stringify(view.slots.map((s) => [s.skill.id, s.level]));
    if (this.slotsMemo.changed(sig)) this.buildSlots(view.slots);
    view.slots.forEach((s, i) => {
      const e = this.slotEls[i];
      if (!e) return;
      e.shade.style.height = `${s.cooldownFraction * 100}%`;
      e.timer.textContent = s.locked ? "" : formatCooldown(s.cooldownMs);
      e.root.classList.toggle("cooling", s.cooldownMs > 0);
      e.root.classList.toggle("flash", (this.flashUntil.get(s.key) ?? 0) > view.now);
    });

    this.updateChips(view.config, view.monsterTypes);
  }

  private updateSupport(s: SupportSlot): void {
    const e = this.support;
    if (!this.supportMemo.changed(JSON.stringify([s.skills.map((k) => k.id), s.ready]))) return;
    e.count.textContent = s.skills.length > 0 ? `${s.ready}/${s.skills.length}` : "";
    e.root.classList.toggle("empty", s.skills.length === 0);
    e.root.title =
      s.skills.length > 0
        ? `Soutien (${s.key}) : lance à la suite ${s.skills.map((k) => k.name).join(", ")}.\nEn auto, chaque renfort est relancé dès qu'il expire. Clic droit : réglages.`
        : `Soutien (${s.key}) : liste vide. Clic droit : choisir les renforts.`;
  }

  private updatePotion(p: PotionSlot): void {
    const e = this.potion;
    if (this.potionMemo.changed(JSON.stringify([p.item?.def, p.item?.name, p.count]))) {
      e.name.textContent = p.item ? p.item.name : "Potion";
      e.count.textContent = p.item ? `×${p.count}` : "";
      e.root.classList.toggle("empty", !p.item);
      e.root.title = p.item
        ? `${p.item.name} (H) · ${p.count} en réserve\n${p.item.description ?? ""}\nClic droit : potions automatiques`
        : "Aucune potion utilisable (H) · boutique : B\nClic droit : potions automatiques";
    }
    // Le contrat ne donne pas la durée de la recharge : on la déduit du début observé.
    if (p.cooldownMs > this.lastPotionCooldown) this.potionCooldownTotal = p.cooldownMs;
    this.lastPotionCooldown = p.cooldownMs;
    e.shade.style.height = `${this.potionCooldownTotal > 0 ? Math.min(1, p.cooldownMs / this.potionCooldownTotal) * 100 : 0}%`;
    e.timer.textContent = formatCooldown(p.cooldownMs);
    e.root.classList.toggle("cooling", p.cooldownMs > 0);
  }

  private buildSlots(slots: SkillSlot[]): void {
    this.slotEls = slots.map((s) => {
      const info = levelInfo(s.skill, s.level);
      const shade = el("div", { className: "slot-shade" });
      const timer = el("span", { className: "slot-timer" });
      const root = el(
        "button",
        {
          type: "button",
          className: `skill-slot${s.locked ? " locked" : ""}`,
          title: `${s.skill.name} ${s.level} (${s.key}) · ${TARGET_TEXT[s.skill.target]}${info.range > 0 ? ` · portée ${info.range}` : ""} · recharge ${info.cooldownMs / 1000} s\n${info.description}`,
        },
        el("span", { className: "slot-key" }, String(s.key)),
        el("span", { className: "slot-name" }, s.skill.name),
        el("span", { className: "slot-lock" }, `Nv ${s.level}`),
        shade,
        timer,
      );
      root.addEventListener("click", () => this.actions.useSlot(s.key));
      return { root, shade, timer };
    });
    this.slotsRow.replaceChildren(...this.slotEls.map((e) => e.root));
  }

  private updateChips(config: AutoCombatConfig, types: ReadonlyMap<MonsterTypeId, MonsterTypeInfo>): void {
    const known = [...types.values()].filter((t) => !t.mvp && !t.escort).sort((a, b) => a.minLevel - b.minLevel || a.name.localeCompare(b.name, "fr"));
    // Types choisis mais absents de la zone : affichés quand même pour pouvoir les retirer.
    const extra = config.targets === "all" ? [] : config.targets.filter((t) => !types.has(t));
    const sig = JSON.stringify([config.targets, known.map((k) => [k.id, k.minLevel, k.maxLevel]), extra]);
    if (!this.chipsMemo.changed(sig)) return;
    const all = el("button", { type: "button", className: `chip${config.targets === "all" ? " on" : ""}`, title: "Chasser tous les monstres" }, "Tous");
    all.addEventListener("click", () => this.actions.targetAll());
    const chips = [
      ...known.map((t) => ({ id: t.id, label: t.name, levels: t.minLevel === t.maxLevel ? `Nv ${t.minLevel}` : `Nv ${t.minLevel}-${t.maxLevel}`, traits: monsterTraitsText(t) })),
      ...extra.map((id) => ({ id, label: id, levels: "absent", traits: "" })),
    ].map((t) => {
      const on = config.targets !== "all" && isTargetSelected(config.targets, t.id);
      const b = el(
        "button",
        { type: "button", className: `chip${on ? " on" : ""}`, title: `${on ? "Retirer de la chasse" : config.targets === "all" ? "Ne chasser que ce type" : "Ajouter à la chasse"}${t.traits ? `\n${t.traits}` : ""}` },
        t.label,
        el("small", {}, ` ${t.levels}`),
      );
      b.addEventListener("click", () => this.actions.toggleTarget(t.id));
      return b;
    });
    this.chips.replaceChildren(el("span", { className: "chips-label" }, "Chasser :"), all, ...chips);
  }
}
