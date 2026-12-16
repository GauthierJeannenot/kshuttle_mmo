/**
 * Groupe : cadres des coéquipiers sous le cadre du joueur, et bandeau des invitations reçues.
 * Le chef peut exclure (×) ; chacun peut quitter. On invite par clic droit sur un joueur
 * ou avec `/inviter Nom`.
 */
import type { EntityId, PartyState } from "../../../shared/protocol";
import { BUILD_LABELS, ROLE_LABELS, ZONE_SHORT_NAMES } from "../game/labels";
import type { PartyInvite } from "../game/state";
import { el } from "./dom";
import { Memo } from "./window";

export interface PartyActions {
  answer: (from: string, accept: boolean) => void;
  leave: () => void;
  kick: (name: string) => void;
}

export interface PartyView {
  party: PartyState | null;
  you: EntityId | null;
  /** Zone où l'on se trouve (pour signaler un coéquipier ailleurs). */
  zone: string | null;
  invites: readonly PartyInvite[];
  now: number;
}

export class PartyPanel {
  private readonly root: HTMLDivElement;
  private readonly members: HTMLDivElement;
  private readonly invites: HTMLDivElement;
  private readonly memo = new Memo();
  private readonly inviteRows = new Map<string, { root: HTMLDivElement; text: HTMLSpanElement }>();

  constructor(
    parent: HTMLElement,
    private readonly actions: PartyActions,
    /** Élément sous lequel se placer (cadre du joueur, de hauteur variable). */
    private readonly anchor: () => HTMLElement | null,
  ) {
    this.members = el("div", { className: "party-members" });
    this.invites = el("div", { className: "party-invites" });
    this.root = el("div", { className: "party-panel" }, this.members, this.invites);
    this.root.addEventListener("contextmenu", (e) => e.preventDefault());
    parent.appendChild(this.root);
  }

  update(view: PartyView): void {
    const a = this.anchor();
    if (a) this.root.style.top = `${a.offsetTop + a.offsetHeight + 8}px`;
    if (this.memo.changed(JSON.stringify([view.party, view.you, view.zone]))) this.renderMembers(view);
    this.updateInvites(view);
  }

  /** Bandeaux d'invitation : créés une fois, seul le compte à rebours change (les boutons restent cliquables). */
  private updateInvites(view: PartyView): void {
    const current = new Set(view.invites.map((i) => i.from));
    for (const [from, row] of this.inviteRows) {
      if (current.has(from)) continue;
      row.root.remove();
      this.inviteRows.delete(from);
    }
    for (const invite of view.invites) {
      let row = this.inviteRows.get(invite.from);
      if (!row) {
        const text = el("span", {});
        const yes = el("button", { type: "button", className: "party-accept" }, "Accepter");
        const no = el("button", { type: "button", className: "party-decline" }, "Refuser");
        yes.addEventListener("click", () => this.actions.answer(invite.from, true));
        no.addEventListener("click", () => this.actions.answer(invite.from, false));
        row = { root: el("div", { className: "party-invite" }, text, yes, no), text };
        this.inviteRows.set(invite.from, row);
        this.invites.append(row.root);
      }
      const left = Math.max(0, Math.ceil((invite.expiresAt - view.now) / 1000));
      const label = `${invite.from} vous invite dans son groupe (${left} s)`;
      if (row.text.textContent !== label) row.text.textContent = label;
    }
  }

  private renderMembers(view: PartyView): void {
    const party = view.party;
    if (!party) {
      this.members.replaceChildren();
      return;
    }
    const leader = party.leader === view.you;
    const rows = party.members
      .filter((m) => m.id !== view.you)
      .map((m) => {
        const ratio = m.maxHp > 0 ? Math.max(0, Math.min(1, m.hp / m.maxHp)) : 0;
        const fill = el("div", { className: "bar-fill hp" });
        fill.style.width = `${ratio * 100}%`;
        const elsewhere = view.zone !== null && m.zone !== view.zone;
        const name = el(
          "span",
          { className: "pm-name", title: `${ROLE_LABELS[m.role]} · ${BUILD_LABELS[m.build]}` },
          `${m.id === party.leader ? "♛ " : ""}${m.name}`,
        );
        const head = el("div", { className: "pm-head" }, el("span", { className: "pm-level" }, String(m.level)), name);
        if (elsewhere) head.append(el("span", { className: "pm-zone" }, ZONE_SHORT_NAMES[m.zone] ?? m.zone));
        if (leader) {
          const kick = el("button", { type: "button", className: "pm-kick", title: `Exclure ${m.name}` }, "×");
          kick.addEventListener("click", () => this.actions.kick(m.name));
          head.append(kick);
        }
        return el(
          "div",
          { className: `party-member${m.hp <= 0 ? " dead" : ""}${elsewhere ? " elsewhere" : ""}` },
          head,
          el("div", { className: "bar", title: "Points de vie" }, fill, el("span", { className: "bar-text" }, `${m.hp} / ${m.maxHp}`)),
        );
      });
    const leave = el("button", { type: "button", className: "party-leave" }, "Quitter le groupe");
    leave.addEventListener("click", () => this.actions.leave());
    this.members.replaceChildren(el("div", { className: "party-title" }, leader ? "Groupe (chef)" : "Groupe"), ...rows, leave);
  }
}
