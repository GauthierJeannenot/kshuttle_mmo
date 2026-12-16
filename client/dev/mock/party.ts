/**
 * Groupes du serveur FACTICE (contrat 2.3), version simple : invitations, chef, exclusion,
 * état `party` envoyé 4 fois par seconde s'il a changé. Le compagnon factice accepte toute
 * invitation au bout d'une seconde. Pas de partage d'XP ni de butin ici (c'est le vrai serveur).
 */
import { BUILD_ROLE, PARTY, type ClientMessage, type EntityId, type PartyState, type RejectReason, type ServerMessage } from "../../../shared/protocol";
import type { Character } from "./world";

interface Party {
  leader: EntityId;
  members: EntityId[];
}

type PartyMessage = Extract<ClientMessage, { t: "party_invite" | "party_answer" | "party_leave" | "party_kick" }>;

export class MockParties {
  private readonly byMember = new Map<EntityId, Party>();
  /** Invitations : invité -> inviteur -> expiration (ms). */
  private readonly invites = new Map<EntityId, Map<EntityId, number>>();
  private readonly lastSent = new Map<EntityId, string>();

  constructor(
    /** Personnages en jeu (clients et compagnon). */
    private readonly online: () => Character[],
    private readonly send: (to: EntityId, msg: ServerMessage) => void,
    private readonly zoneId: string,
  ) {}

  members(id: EntityId): EntityId[] | null {
    return this.byMember.get(id)?.members ?? null;
  }

  handle(me: Character, msg: PartyMessage): void {
    const reason = this.apply(me, msg);
    if (reason) this.send(me.id, { t: "rejected", action: msg.t, reason });
  }

  private byName(name: string): Character | undefined {
    const wanted = name.toLowerCase();
    return this.online().find((c) => c.name.toLowerCase() === wanted);
  }

  private apply(me: Character, msg: PartyMessage): RejectReason | null {
    const party = this.byMember.get(me.id);
    switch (msg.t) {
      case "party_invite": {
        const target = this.byName(msg.name);
        if (!target) return "player_not_found";
        if (target.id === me.id) return "invalid_target";
        if (party && party.leader !== me.id) return "not_party_leader";
        if (party && party.members.length >= PARTY.maxSize) return "party_full";
        if (this.byMember.has(target.id)) return "already_in_party";
        const forTarget = this.invites.get(target.id) ?? new Map<EntityId, number>();
        forTarget.set(me.id, Date.now() + PARTY.inviteTtlMs);
        this.invites.set(target.id, forTarget);
        if (target.bot) setTimeout(() => this.apply(target, { t: "party_answer", from: me.name, accept: true }), 1000);
        else this.send(target.id, { t: "party_invite", from: me.name });
        return null;
      }
      case "party_answer": {
        const inviter = this.byName(msg.from);
        const expires = inviter ? this.invites.get(me.id)?.get(inviter.id) : undefined;
        if (!inviter || expires === undefined || expires < Date.now()) return msg.accept ? "no_invite" : null;
        this.invites.get(me.id)!.delete(inviter.id);
        if (!msg.accept) {
          this.send(inviter.id, { t: "party_declined", name: me.name });
          return null;
        }
        if (party) return "already_in_party";
        let target = this.byMember.get(inviter.id);
        if (target && target.leader !== inviter.id) return "no_invite";
        if (target && target.members.length >= PARTY.maxSize) return "party_full";
        if (!target) {
          target = { leader: inviter.id, members: [inviter.id] };
          this.byMember.set(inviter.id, target);
        }
        target.members.push(me.id);
        this.byMember.set(me.id, target);
        this.invites.delete(me.id);
        return null;
      }
      case "party_leave":
        if (!party) return "no_party";
        this.remove(me.id);
        return null;
      case "party_kick": {
        if (!party) return "no_party";
        if (party.leader !== me.id) return "not_party_leader";
        const target = party.members.find((id) => id !== me.id && this.online().find((c) => c.id === id)?.name.toLowerCase() === msg.name.toLowerCase());
        if (!target) return "player_not_found";
        this.remove(target);
        return null;
      }
    }
  }

  /** Retire un joueur de son groupe (départ, exclusion, déconnexion). */
  remove(id: EntityId): void {
    this.invites.delete(id);
    const party = this.byMember.get(id);
    if (!party) return;
    party.members = party.members.filter((m) => m !== id);
    this.byMember.delete(id);
    if (party.leader === id) party.leader = party.members[0] ?? id;
    if (party.members.length <= 1) for (const m of party.members) this.byMember.delete(m);
    this.flush([id]);
  }

  /** Envoie `party` aux joueurs dont l'état a changé (appelé 4 fois par seconde). */
  flush(extra: EntityId[] = []): void {
    const chars = new Map(this.online().map((c) => [c.id, c]));
    for (const c of [...chars.values()].filter((c) => !c.bot).map((c) => c.id).concat(extra)) {
      const party = this.byMember.get(c);
      const state: PartyState | null = party
        ? {
            leader: party.leader,
            members: party.members
              .map((id) => chars.get(id))
              .filter((m): m is Character => m !== undefined)
              .map((m) => ({ id: m.id, name: m.name, level: m.level, role: BUILD_ROLE[m.build], build: m.build, zone: this.zoneId, hp: Math.ceil(m.hp), maxHp: m.maxHp })),
          }
        : null;
      const json = JSON.stringify(state);
      if ((this.lastSent.get(c) ?? "null") === json) continue;
      this.lastSent.set(c, json);
      this.send(c, { t: "party", party: state });
    }
  }
}
