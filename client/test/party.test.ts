import { describe, expect, it } from "vitest";
import type { ClientMessage, PartyState } from "../../shared/protocol";
import { PARTY } from "../../shared/protocol";
import { parseCommand } from "../src/game/commands";
import { GameSession } from "../src/game/session";
import { parseServerMessage } from "../src/net/messages";
import { validateClientMessage } from "../dev/mock/validate";
import { entity, monster, openZone, selfState, snapshot, welcome } from "./helpers";

class FakeSender {
  isOpen = true;
  sent: ClientMessage[] = [];
  send(msg: ClientMessage) {
    this.sent.push(msg);
    return true;
  }
}

function member(id: string, extra: Partial<PartyState["members"][number]> = {}) {
  return { id, name: id === "me" ? "Moi" : id, level: 3, role: "support" as const, build: "volva" as const, zone: "test", hp: 80, maxHp: 100, ...extra };
}

function ready() {
  const sender = new FakeSender();
  const session = new GameSession(sender);
  session.onMessage(welcome({ self: selfState(), zone: openZone() }), 0);
  session.onMessage(snapshot(1, [entity("me", 5, 5, { name: "Moi" }), entity("bob", 6, 6)], 0, 1_000_000), 0);
  return { sender, session, state: session.state };
}

describe("commandes de chat", () => {
  it("reconnaît les commandes de groupe, en français ou en anglais", () => {
    expect(parseCommand("salut")).toBeNull();
    expect(parseCommand("/inviter Bob")).toEqual({ kind: "invite", name: "Bob" });
    expect(parseCommand("/invite  Bob ")).toEqual({ kind: "invite", name: "Bob" });
    expect(parseCommand("/quitter")).toEqual({ kind: "leave" });
    expect(parseCommand("/exclure Bob")).toEqual({ kind: "kick", name: "Bob" });
    expect(parseCommand("/g on y va")).toEqual({ kind: "party", text: "on y va" });
    expect(parseCommand("/inviter")).toEqual({ kind: "unknown" });
    expect(parseCommand("/danse")).toEqual({ kind: "unknown" });
  });

  it("/inviter, /g, /quitter partent comme intentions ; une commande inconnue reste locale", () => {
    const { sender, session, state } = ready();
    expect(session.chat("zone", "/inviter Bob", 0)).toBe("sent");
    expect(sender.sent.at(-1)).toEqual({ t: "party_invite", name: "Bob" });
    expect(session.chat("zone", "/g coucou", 0)).toBe("sent");
    expect(sender.sent.at(-1)).toEqual({ t: "chat", channel: "party", text: "coucou" });
    const before = sender.sent.length;
    expect(session.chat("zone", "/danse", 0)).toBe("unknown_command");
    expect(session.chat("zone", "/quitter", 0)).toBe("sent");
    expect(sender.sent.length).toBe(before);
    expect(state.notices.at(-1)?.text).toContain("pas dans un groupe");
  });
});

describe("état du groupe", () => {
  it("invitation reçue, acceptée, puis groupe affiché ; les monstres du groupe ne sont plus « à un autre »", () => {
    const { sender, session, state } = ready();
    session.onMessage({ t: "party_invite", from: "bob" }, 1000);
    expect(state.invites).toEqual([{ from: "bob", expiresAt: 1000 + PARTY.inviteTtlMs }]);
    session.partyAnswer("bob", true);
    expect(sender.sent.at(-1)).toEqual({ t: "party_answer", from: "bob", accept: true });
    expect(state.invites).toEqual([]);

    const tagged = monster("m1", 7, 7, "imp", { taggedBy: "bob" });
    expect(state.isTaggedByOther(tagged)).toBe(true);
    session.onMessage({ t: "party", party: { leader: "bob", members: [member("bob"), member("me")] } }, 1100);
    expect(state.party?.leader).toBe("bob");
    expect(state.isPartyMember("bob")).toBe(true);
    expect(state.isTaggedByOther(tagged)).toBe(false);
    expect(state.canInvite).toBe(false);
    expect(state.chat.at(-1)?.text).toBe("bob rejoint le groupe.");

    session.onMessage({ t: "party", party: null }, 1200);
    expect(state.party).toBeNull();
    expect(state.chat.at(-1)?.text).toBe("Vous n'êtes plus dans un groupe.");
  });

  it("une invitation expire localement après PARTY.inviteTtlMs", () => {
    const { session, state } = ready();
    session.onMessage({ t: "party_invite", from: "bob" }, 0);
    state.prune(PARTY.inviteTtlMs - 1);
    expect(state.invites.length).toBe(1);
    state.prune(PARTY.inviteTtlMs);
    expect(state.invites.length).toBe(0);
  });

  it("refus locaux : non-chef, groupe plein, soi-même, exclusion d'un inconnu", () => {
    const { sender, session, state } = ready();
    expect(session.partyInvite("moi")).toBe(false);
    session.onMessage({ t: "party", party: { leader: "bob", members: [member("bob"), member("me")] } }, 0);
    expect(session.partyInvite("Carl")).toBe(false);
    expect(session.partyKick("bob")).toBe(false);
    session.onMessage({ t: "party", party: { leader: "me", members: [member("me"), member("bob"), member("carl")] } }, 0);
    expect(state.chat.some((l) => l.text === "Moi devient chef du groupe.")).toBe(true);
    expect(session.partyInvite("Dana")).toBe(false);
    expect(session.partyKick("Zed")).toBe(false);
    expect(sender.sent.filter((m) => m.t.startsWith("party_"))).toEqual([]);
    expect(session.partyKick("carl")).toBe(true);
    expect(sender.sent.at(-1)).toEqual({ t: "party_kick", name: "carl" });
  });

  it("la déconnexion oublie le groupe et les invitations", () => {
    const { session, state } = ready();
    session.onMessage({ t: "party_invite", from: "bob" }, 0);
    session.onMessage({ t: "party", party: { leader: "me", members: [member("me"), member("bob")] } }, 0);
    session.onDisconnected();
    expect(state.party).toBeNull();
    expect(state.invites).toEqual([]);
  });
});

describe("contrat 2.3", () => {
  it("décode party, party_invite, party_declined ; rejette un groupe mal formé", () => {
    expect(parseServerMessage(JSON.stringify({ t: "party", party: null }))).toEqual({ t: "party", party: null });
    const party = { leader: "a", members: [member("a")] };
    expect(parseServerMessage(JSON.stringify({ t: "party", party }))).toEqual({ t: "party", party });
    expect(parseServerMessage(JSON.stringify({ t: "party", party: { leader: "a", members: [{ id: "a" }] } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: "party_invite", from: "Bob" }))).not.toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: "party_declined" }))).toBeNull();
  });

  it("le factice valide les messages de groupe comme le contrat", () => {
    expect(validateClientMessage({ t: "party_invite", name: "Bob" })).toBeNull();
    expect(validateClientMessage({ t: "party_answer", from: "Bob", accept: true })).toBeNull();
    expect(validateClientMessage({ t: "party_leave" })).toBeNull();
    expect(validateClientMessage({ t: "party_kick", name: "Bob" })).toBeNull();
    expect(validateClientMessage({ t: "chat", channel: "party", text: "x" })).toBeNull();
    expect(validateClientMessage({ t: "party_invite", name: "B" })).not.toBeNull();
    expect(validateClientMessage({ t: "party_answer", from: "Bob" })).not.toBeNull();
  });
});
