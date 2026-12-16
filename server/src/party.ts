/**
 * Groupes de joueurs (contrat 2.3, voir `PARTY`).
 *
 * Gestion pure, sans réseau : membres, chef, invitations. Les joueurs sont désignés par leur
 * identifiant d'entité (`p<id du personnage>`), stable d'une zone à l'autre. La passerelle
 * traduit les noms, envoie les messages et applique les changements signalés.
 */

import { PARTY, type EntityId, type RejectReason } from "../../shared/protocol.ts";

export interface Party {
  /** Membres dans l'ordre d'arrivée ; le chef est `leader`. */
  members: EntityId[];
  leader: EntityId;
}

interface Invite {
  from: EntityId;
  to: EntityId;
  /** Expiration, en millisecondes (horloge fournie par l'appelant). */
  expiresAt: number;
}

/** Ce qu'une opération a changé, pour que la passerelle prévienne les joueurs concernés. */
export interface PartyChanges {
  /** Joueurs dont l'état de groupe a changé (dont ceux qui n'ont plus de groupe). */
  touched: Set<EntityId>;
  /** Invitations caduques à signaler à l'inviteur (`party_declined`). */
  declined: Array<{ inviter: EntityId; invitee: EntityId }>;
}

export type PartyResult = { ok: true; changes: PartyChanges } | { ok: false; reason: RejectReason };

function noChanges(): PartyChanges {
  return { touched: new Set(), declined: [] };
}

export class PartyManager {
  private readonly byMember = new Map<EntityId, Party>();
  /** Invitations en cours, par invité puis par inviteur. */
  private readonly invites = new Map<EntityId, Map<EntityId, Invite>>();

  partyOf(id: EntityId): Party | undefined {
    return this.byMember.get(id);
  }

  /** Vrai si les deux joueurs sont le même ou dans le même groupe. */
  sameParty(a: EntityId, b: EntityId): boolean {
    if (a === b) return true;
    const party = this.byMember.get(a);
    return party !== undefined && party === this.byMember.get(b);
  }

  /** Tous les groupes existants. */
  parties(): Party[] {
    return [...new Set(this.byMember.values())];
  }

  hasInvite(to: EntityId, from: EntityId, now: number): boolean {
    const inv = this.invites.get(to)?.get(from);
    return inv !== undefined && inv.expiresAt > now;
  }

  /** `from` invite `to` ; une invitation précédente du même inviteur est remplacée. */
  invite(from: EntityId, to: EntityId, now: number): PartyResult {
    if (from === to) return { ok: false, reason: "invalid_target" };
    const party = this.byMember.get(from);
    if (party && party.leader !== from) return { ok: false, reason: "not_party_leader" };
    if (party && party.members.length >= PARTY.maxSize) return { ok: false, reason: "party_full" };
    if (this.byMember.has(to)) return { ok: false, reason: "already_in_party" };
    let forTarget = this.invites.get(to);
    if (!forTarget) this.invites.set(to, (forTarget = new Map()));
    forTarget.set(from, { from, to, expiresAt: now + PARTY.inviteTtlMs });
    return { ok: true, changes: noChanges() };
  }

  /** `to` répond à l'invitation de `from`. */
  answer(to: EntityId, from: EntityId, accept: boolean, now: number): PartyResult {
    const changes = noChanges();
    if (!this.hasInvite(to, from, now)) {
      // Refuser une invitation inexistante n'est pas une faute.
      return accept ? { ok: false, reason: "no_invite" } : { ok: true, changes };
    }
    if (!accept) {
      this.dropInvite(to, from);
      changes.declined.push({ inviter: from, invitee: to });
      return { ok: true, changes };
    }
    if (this.byMember.has(to)) return { ok: false, reason: "already_in_party" };
    let party = this.byMember.get(from);
    if (party && party.leader !== from) {
      // L'inviteur n'est plus chef : l'invitation est caduque.
      this.dropInvite(to, from);
      return { ok: false, reason: "no_invite" };
    }
    if (party && party.members.length >= PARTY.maxSize) return { ok: false, reason: "party_full" };
    if (!party) {
      party = { members: [from], leader: from };
      this.byMember.set(from, party);
    }
    party.members.push(to);
    this.byMember.set(to, party);
    // Ses autres invitations n'ont plus d'objet.
    for (const inv of this.invites.get(to)?.values() ?? []) {
      if (inv.from !== from) changes.declined.push({ inviter: inv.from, invitee: to });
    }
    this.invites.delete(to);
    if (party.members.length >= PARTY.maxSize) this.dropInvitesFrom(party.leader, changes);
    for (const m of party.members) changes.touched.add(m);
    return { ok: true, changes };
  }

  /** Quitter son groupe. */
  leave(id: EntityId): PartyResult {
    const party = this.byMember.get(id);
    if (!party) return { ok: false, reason: "no_party" };
    const changes = noChanges();
    this.removeMember(party, id, changes);
    return { ok: true, changes };
  }

  /** Le chef exclut un membre. */
  kick(leader: EntityId, target: EntityId | null): PartyResult {
    const party = this.byMember.get(leader);
    if (!party) return { ok: false, reason: "no_party" };
    if (party.leader !== leader) return { ok: false, reason: "not_party_leader" };
    if (target === null || target === leader || !party.members.includes(target)) return { ok: false, reason: "player_not_found" };
    const changes = noChanges();
    this.removeMember(party, target, changes);
    return { ok: true, changes };
  }

  /** Déconnexion : quitte son groupe et oublie ses invitations, reçues comme envoyées. */
  disconnect(id: EntityId): PartyChanges {
    const changes = noChanges();
    const party = this.byMember.get(id);
    if (party) this.removeMember(party, id, changes);
    for (const inv of this.invites.get(id)?.values() ?? []) changes.declined.push({ inviter: inv.from, invitee: id });
    this.invites.delete(id);
    this.dropInvitesFrom(id, changes, false);
    return changes;
  }

  /** Retire les invitations expirées et les signale à leur inviteur. */
  expire(now: number): PartyChanges {
    const changes = noChanges();
    for (const [to, forTarget] of this.invites) {
      for (const [from, inv] of forTarget) {
        if (inv.expiresAt > now) continue;
        forTarget.delete(from);
        changes.declined.push({ inviter: from, invitee: to });
      }
      if (forTarget.size === 0) this.invites.delete(to);
    }
    return changes;
  }

  private removeMember(party: Party, id: EntityId, changes: PartyChanges): void {
    for (const m of party.members) changes.touched.add(m);
    party.members = party.members.filter((m) => m !== id);
    this.byMember.delete(id);
    if (party.leader === id) {
      // Le chef part : ses invitations tombent, le membre arrivé juste après lui prend la tête.
      this.dropInvitesFrom(id, changes);
      party.leader = party.members[0] ?? id;
    }
    if (party.members.length <= 1) {
      for (const m of party.members) this.byMember.delete(m);
      this.dropInvitesFrom(party.leader, changes);
      party.members = [];
    }
  }

  private dropInvitesFrom(from: EntityId, changes: PartyChanges, notify = true): void {
    for (const [to, forTarget] of this.invites) {
      if (!forTarget.delete(from)) continue;
      if (notify) changes.declined.push({ inviter: from, invitee: to });
      if (forTarget.size === 0) this.invites.delete(to);
    }
  }

  private dropInvite(to: EntityId, from: EntityId): void {
    const forTarget = this.invites.get(to);
    forTarget?.delete(from);
    if (forTarget?.size === 0) this.invites.delete(to);
  }
}
