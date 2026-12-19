/**
 * Cadre du joueur : nom, classe, niveau, PV, XP, XP de métier, monnaies, points à répartir, heure de bonus (2.24),
 * renforts, incantation, assis.
 */
import { BONUS_HOUR, type EntityState, type SelfState, type SkillInfo } from "../../../shared/protocol";
import { formatStat, JOB_LABELS } from "../game/labels";
import { ELEMENT_NAMES } from "../game/monster-traits";
import { el } from "./dom";
import { Memo } from "./window";

export class PlayerFrame {
  private readonly name: HTMLSpanElement;
  private readonly level: HTMLSpanElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpText: HTMLSpanElement;
  private readonly xpFill: HTMLDivElement;
  private readonly xpText: HTMLSpanElement;
  private readonly jobFill: HTMLDivElement;
  private readonly jobText: HTMLSpanElement;
  private readonly money: HTMLDivElement;
  private readonly points: HTMLButtonElement;
  private readonly buffs: HTMLDivElement;
  private readonly bonus: HTMLButtonElement;
  private bonusActive = false;
  private readonly memo = new Memo();

  constructor(parent: HTMLElement, onOpenCharacter: () => void, onToggleBonus: (enabled: boolean) => void = () => {}) {
    this.name = el("span", { className: "pf-name" });
    this.level = el("span", { className: "pf-level" });
    this.hpFill = el("div", { className: "bar-fill hp" });
    this.hpText = el("span", { className: "bar-text" });
    this.xpFill = el("div", { className: "bar-fill xp" });
    this.xpText = el("span", { className: "bar-text" });
    this.jobFill = el("div", { className: "bar-fill xp job" });
    this.jobText = el("span", { className: "bar-text" });
    this.money = el("div", { className: "pf-money" });
    this.buffs = el("div", { className: "pf-buffs" });
    this.points = el("button", { type: "button", className: "pf-points", title: "Répartir (C)" });
    this.points.addEventListener("click", onOpenCharacter);
    this.bonus = el("button", { type: "button", className: "pf-bonus" });
    this.bonus.addEventListener("click", () => onToggleBonus(!this.bonusActive));
    parent.appendChild(
      el(
        "div",
        { className: "player-frame" },
        el("div", { className: "pf-head" }, this.level, this.name, this.points),
        el("div", { className: "bar", title: "Points de vie" }, this.hpFill, this.hpText),
        el("div", { className: "bar bar-xp", title: "Expérience" }, this.xpFill, this.xpText),
        el("div", { className: "bar bar-xp", title: "Expérience de métier (1 point de compétence par niveau de métier)" }, this.jobFill, this.jobText),
        this.money,
        this.bonus,
        this.buffs,
      ),
    );
  }

  /** Renforts actifs avec leur temps restant (`serverNow` = horloge serveur estimée). */
  private updateBuffs(me: SelfState | null, skills: readonly Pick<SkillInfo, "id" | "name">[], serverNow: number | null, itemName: (def: string) => string): void {
    const active = me && serverNow !== null ? me.buffs.filter((b) => b.until > serverNow) : [];
    const hots = me && serverNow !== null ? (me.hots ?? []).filter((h) => h.until > serverNow) : [];
    // Renfort donné par l'homoncule (2.21) : compétence `homun:<id>`, nommée par la liste des compétences d'homoncule.
    const skillName = (id: string) => skills.find((s) => s.id === id)?.name ?? id;
    const casting = me?.casting && serverNow !== null && me.casting.until > serverNow ? me.casting : null;
    this.buffs.replaceChildren(
      ...(casting
        ? [el("span", { className: "buff cast", title: "Incantation en cours (se déplacer l'annule)" }, `✶ ${skillName(casting.skill)} · ${((casting.until - serverNow!) / 1000).toFixed(1)} s`)]
        : []),
      ...(me?.sitting ? [el("span", { className: "buff sit", title: "Assis : régénération doublée (V pour se relever)" }, "Assis")] : []),
      ...active.map((b) => {
        const left = Math.ceil((b.until - serverNow!) / 1000);
        // Renfort sans stat (2.11) : élément d'arme, riposte, barrière… décrit par le nom de la compétence.
        // Potion de renfort ou huile (2.19) : nommée par l'objet.
        const origin = b.item ? itemName(b.item) : skillName(b.skill ?? "");
        const what = b.stat ? formatStat(b.stat, b.amount) : b.element ? `Arme : ${ELEMENT_NAMES[b.element]}` : origin;
        return el("span", { className: b.item ? "buff potion" : "buff", title: `${origin} : ${what}` }, `${what} · ${left} s`);
      }),
      ...hots.map((h) => {
        const left = Math.ceil((h.until - serverNow!) / 1000);
        // Soin d'une compétence, ou d'une potion (contrat 2.15 : une seule potion de PV à la fois).
        const what = h.item ? itemName(h.item) : h.skill ? skillName(h.skill) : "Soin";
        const title = h.item ? `${what} : soin sur la durée, aucune autre potion de PV avant la fin` : `${what} : soin sur la durée`;
        return el("span", { className: "buff hot", title }, `✚ ${what} · ${left} s`);
      }),
    );
  }

  /** Heure de bonus (2.24) : bouton marche/pause avec le temps restant du jour. Fonction de rendu seule. */
  updateBonus(me: SelfState | null, remainingMs: number): void {
    const active = !!me?.bonus.active && remainingMs > 0;
    this.bonusActive = active;
    this.bonus.hidden = !me;
    const min = Math.floor(remainingMs / 60_000);
    const sec = Math.floor((remainingMs % 60_000) / 1000);
    const left = `${min}:${String(sec).padStart(2, "0")}`;
    const text = remainingMs <= 0 ? "Bonus épuisé pour aujourd'hui" : active ? `⏸ Bonus ×${BONUS_HOUR.multiplier} · ${left}` : `▶ Bonus ×${BONUS_HOUR.multiplier} · ${left}`;
    if (this.bonus.textContent !== text) this.bonus.textContent = text;
    this.bonus.disabled = remainingMs <= 0;
    this.bonus.classList.toggle("on", active);
    this.bonus.title =
      `Heure de bonus : ${BONUS_HOUR.durationMs / 60_000} min par jour (remise à zéro à ${BONUS_HOUR.resetHour} h), à allumer et mettre en pause quand vous voulez. ` +
      "Allumée : XP de base et de métier des monstres doublées, chances des composants de forge et des âmes doublées.";
  }

  update(
    me: SelfState | null,
    entity: EntityState | undefined,
    name: string,
    skills: readonly Pick<SkillInfo, "id" | "name">[] = [],
    serverNow: number | null = null,
    itemName: (def: string) => string = (def) => def,
  ): void {
    this.updateBuffs(me, skills, serverNow, itemName);
    const hp = entity?.hp ?? 0;
    const maxHp = entity?.maxHp ?? me?.derived.maxHp ?? 0;
    const sig = JSON.stringify([me?.level, me?.xp, me?.xpToNext, me?.currency, me?.huntCurrency, me?.unspentPoints, me?.job, me?.jobLevel, me?.jobXp, me?.jobXpToNext, me?.skills, hp, maxHp, name]);
    if (!this.memo.changed(sig)) return;
    this.name.textContent = me ? `${name} · ${JOB_LABELS[me.job]} ${me.jobLevel}` : name;
    this.level.textContent = me ? String(me.level) : "–";
    this.level.title = "Niveau";
    const ratio = maxHp > 0 ? hp / maxHp : 0;
    this.hpFill.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
    this.hpText.textContent = `${hp} / ${maxHp} PV`;
    if (me) {
      const xpRatio = me.xpToNext > 0 ? me.xp / me.xpToNext : 1;
      this.xpFill.style.width = `${Math.max(0, Math.min(1, xpRatio)) * 100}%`;
      this.xpText.textContent = me.xpToNext > 0 ? `${me.xp} / ${me.xpToNext} XP` : "Niveau maximum";
      const jobRatio = me.jobXpToNext > 0 ? me.jobXp / me.jobXpToNext : 1;
      this.jobFill.style.width = `${Math.max(0, Math.min(1, jobRatio)) * 100}%`;
      this.jobText.textContent = me.jobXpToNext > 0 ? `Métier ${me.jobLevel} · ${me.jobXp} / ${me.jobXpToNext}` : `Métier ${me.jobLevel} (maximum)`;
      this.money.replaceChildren(
        el("span", { className: "coin", title: "Monnaie courante" }, `◉ ${me.currency}`),
        el("span", { className: "coin hunt", title: "Monnaie de chasse" }, `✦ ${me.huntCurrency}`),
      );
      this.points.hidden = me.unspentPoints <= 0;
      this.points.textContent = `+${me.unspentPoints} point${me.unspentPoints > 1 ? "s" : ""}`;
    }
  }
}
