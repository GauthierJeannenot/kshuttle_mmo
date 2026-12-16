/** Cadre du joueur : nom, rôle, niveau, PV, XP, monnaies, points à répartir, renforts, incantation, assis. */
import type { EntityState, SelfState, SkillInfo } from "../../../shared/protocol";
import { BUILD_LABELS, formatStat } from "../game/labels";
import { el } from "./dom";
import { Memo } from "./window";

export class PlayerFrame {
  private readonly name: HTMLSpanElement;
  private readonly level: HTMLSpanElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpText: HTMLSpanElement;
  private readonly xpFill: HTMLDivElement;
  private readonly xpText: HTMLSpanElement;
  private readonly money: HTMLDivElement;
  private readonly points: HTMLButtonElement;
  private readonly buffs: HTMLDivElement;
  private readonly memo = new Memo();

  constructor(parent: HTMLElement, onOpenCharacter: () => void) {
    this.name = el("span", { className: "pf-name" });
    this.level = el("span", { className: "pf-level" });
    this.hpFill = el("div", { className: "bar-fill hp" });
    this.hpText = el("span", { className: "bar-text" });
    this.xpFill = el("div", { className: "bar-fill xp" });
    this.xpText = el("span", { className: "bar-text" });
    this.money = el("div", { className: "pf-money" });
    this.buffs = el("div", { className: "pf-buffs" });
    this.points = el("button", { type: "button", className: "pf-points", title: "Répartir (C)" });
    this.points.addEventListener("click", onOpenCharacter);
    parent.appendChild(
      el(
        "div",
        { className: "player-frame" },
        el("div", { className: "pf-head" }, this.level, this.name, this.points),
        el("div", { className: "bar", title: "Points de vie" }, this.hpFill, this.hpText),
        el("div", { className: "bar bar-xp", title: "Expérience" }, this.xpFill, this.xpText),
        this.money,
        this.buffs,
      ),
    );
  }

  /** Renforts actifs avec leur temps restant (`serverNow` = horloge serveur estimée). */
  private updateBuffs(me: SelfState | null, skills: readonly SkillInfo[], serverNow: number | null): void {
    const active = me && serverNow !== null ? me.buffs.filter((b) => b.until > serverNow) : [];
    const hots = me && serverNow !== null ? (me.hots ?? []).filter((h) => h.until > serverNow) : [];
    const skillName = (id: string) => skills.find((s) => s.id === id)?.name ?? id;
    const casting = me?.casting && serverNow !== null && me.casting.until > serverNow ? me.casting : null;
    this.buffs.replaceChildren(
      ...(casting
        ? [el("span", { className: "buff cast", title: "Incantation en cours (se déplacer l'annule)" }, `✶ ${skillName(casting.skill)} · ${((casting.until - serverNow!) / 1000).toFixed(1)} s`)]
        : []),
      ...(me?.sitting ? [el("span", { className: "buff sit", title: "Assis : régénération doublée (V pour se relever)" }, "Assis")] : []),
      ...active.map((b) => {
        const left = Math.ceil((b.until - serverNow!) / 1000);
        return el("span", { className: "buff", title: `${skillName(b.skill)} : ${formatStat(b.stat, b.amount)}` }, `${formatStat(b.stat, b.amount)} · ${left} s`);
      }),
      ...hots.map((h) => {
        const left = Math.ceil((h.until - serverNow!) / 1000);
        return el("span", { className: "buff hot", title: `${skillName(h.skill)} : soin sur la durée` }, `✚ ${skillName(h.skill)} · ${left} s`);
      }),
    );
  }

  update(me: SelfState | null, entity: EntityState | undefined, name: string, skills: readonly SkillInfo[] = [], serverNow: number | null = null): void {
    this.updateBuffs(me, skills, serverNow);
    const hp = entity?.hp ?? 0;
    const maxHp = entity?.maxHp ?? me?.derived.maxHp ?? 0;
    const sig = JSON.stringify([me?.level, me?.xp, me?.xpToNext, me?.currency, me?.huntCurrency, me?.unspentPoints, me?.build, hp, maxHp, name]);
    if (!this.memo.changed(sig)) return;
    this.name.textContent = me ? `${name} · ${BUILD_LABELS[me.build]}` : name;
    this.level.textContent = me ? String(me.level) : "–";
    this.level.title = "Niveau";
    const ratio = maxHp > 0 ? hp / maxHp : 0;
    this.hpFill.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
    this.hpText.textContent = `${hp} / ${maxHp} PV`;
    if (me) {
      const xpRatio = me.xpToNext > 0 ? me.xp / me.xpToNext : 1;
      this.xpFill.style.width = `${Math.max(0, Math.min(1, xpRatio)) * 100}%`;
      this.xpText.textContent = me.xpToNext > 0 ? `${me.xp} / ${me.xpToNext} XP` : "Niveau maximum";
      this.money.replaceChildren(
        el("span", { className: "coin", title: "Monnaie courante" }, `◉ ${me.currency}`),
        el("span", { className: "coin hunt", title: "Monnaie de chasse" }, `✦ ${me.huntCurrency}`),
      );
      this.points.hidden = me.unspentPoints <= 0;
      this.points.textContent = `+${me.unspentPoints} point${me.unspentPoints > 1 ? "s" : ""}`;
    }
  }
}
