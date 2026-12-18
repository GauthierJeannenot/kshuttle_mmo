/**
 * Groupes de joueurs (contrat 2.3) : gestion des groupes, partage dans la simulation,
 * messages de bout en bout par la passerelle.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PARTY, PROTOCOL_VERSION, type ServerMessage } from "../../shared/protocol.ts";
import { newCharacterData } from "../src/character.ts";
import { MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { xpFactor, xpToNext } from "../src/content/progression.ts";
import type { CharacterData } from "../src/character.ts";

/** XP cumulée depuis le niveau 1 (la table de Ragnarok fait passer des niveaux dès 9 XP). */
function totalXp(d: CharacterData): number {
  let xp = d.xp;
  for (let l = 1; l < d.level; l++) xp += xpToNext(l);
  return xp;
}
import { GameServer, silentLogger } from "../src/gateway.ts";
import { PartyManager } from "../src/party.ts";
import { World, type Monster } from "../src/world.ts";
import { zoneFromMap } from "../src/zone.ts";
import { is, MemoryCharacterStore, TestClient, jobData } from "./helpers.ts";

describe("gestion des groupes", () => {
  it("invitation acceptée : groupe créé, l'inviteur est chef", () => {
    const pm = new PartyManager();
    assert.deepEqual(pm.invite("a", "b", 0), { ok: true, changes: { touched: new Set(), declined: [] } });
    const r = pm.answer("b", "a", true, 1000);
    assert.ok(r.ok);
    assert.deepEqual([...r.changes.touched].sort(), ["a", "b"]);
    assert.deepEqual(pm.partyOf("a"), { members: ["a", "b"], leader: "a" });
    assert.ok(pm.sameParty("a", "b"));
    assert.ok(!pm.sameParty("a", "c"));
  });

  it("refus : soi-même, non-chef, groupe plein, déjà en groupe, invitation absente ou expirée", () => {
    const pm = new PartyManager();
    assert.deepEqual(pm.invite("a", "a", 0), { ok: false, reason: "invalid_target" });
    pm.invite("a", "b", 0);
    pm.answer("b", "a", true, 0);
    assert.deepEqual(pm.invite("b", "c", 0), { ok: false, reason: "not_party_leader" });
    assert.deepEqual(pm.answer("c", "a", true, 0), { ok: false, reason: "no_invite" });
    pm.invite("a", "c", 0);
    assert.deepEqual(pm.answer("c", "a", true, PARTY.inviteTtlMs + 1), { ok: false, reason: "no_invite" }, "expirée");
    pm.invite("a", "c", 0);
    pm.answer("c", "a", true, 0);
    assert.deepEqual(pm.invite("a", "d", 0), { ok: false, reason: "party_full" });
    assert.deepEqual(pm.invite("d", "c", 0), { ok: false, reason: "already_in_party" });
    // Invitation reçue avant d'entrer dans un groupe, acceptée après.
    pm.invite("d", "e", 0);
    pm.invite("f", "e", 0);
    pm.answer("e", "f", true, 0);
    assert.deepEqual(pm.answer("e", "d", true, 0), { ok: false, reason: "no_invite" }, "invitations tombées en entrant");
    assert.deepEqual(pm.invite("d", "a", 0), { ok: false, reason: "already_in_party" });
    // Refuser une invitation inexistante n'est pas une faute.
    assert.ok(pm.answer("e", "z", false, 0).ok);
  });

  it("refus et expiration sont signalés à l'inviteur", () => {
    const pm = new PartyManager();
    pm.invite("a", "b", 0);
    pm.invite("a", "c", 0);
    const r = pm.answer("b", "a", false, 0);
    assert.ok(r.ok);
    assert.deepEqual(r.changes.declined, [{ inviter: "a", invitee: "b" }]);
    assert.deepEqual(pm.expire(PARTY.inviteTtlMs - 1).declined, []);
    assert.deepEqual(pm.expire(PARTY.inviteTtlMs).declined, [{ inviter: "a", invitee: "c" }]);
  });

  it("le chef part : le membre suivant prend la tête ; à un seul membre, le groupe est dissous", () => {
    const pm = new PartyManager();
    for (const x of ["b", "c"]) {
      pm.invite("a", x, 0);
      pm.answer(x, "a", true, 0);
    }
    assert.ok(pm.leave("a").ok);
    assert.deepEqual(pm.partyOf("b"), { members: ["b", "c"], leader: "b" });
    assert.equal(pm.partyOf("a"), undefined);
    const changes = pm.disconnect("c");
    assert.deepEqual([...changes.touched].sort(), ["b", "c"]);
    assert.equal(pm.partyOf("b"), undefined, "dissous");
    assert.deepEqual(pm.leave("b"), { ok: false, reason: "no_party" });
  });

  it("exclusion par le chef seulement, d'un membre du groupe", () => {
    const pm = new PartyManager();
    for (const x of ["b", "c"]) {
      pm.invite("a", x, 0);
      pm.answer(x, "a", true, 0);
    }
    assert.deepEqual(pm.kick("b", "c"), { ok: false, reason: "not_party_leader" });
    assert.deepEqual(pm.kick("a", null), { ok: false, reason: "player_not_found" });
    assert.deepEqual(pm.kick("a", "a"), { ok: false, reason: "player_not_found" });
    assert.ok(pm.kick("a", "c").ok);
    assert.deepEqual(pm.partyOf("a")?.members, ["a", "b"]);
    assert.deepEqual(pm.kick("z", "a"), { ok: false, reason: "no_party" });
  });
});

// Salle ouverte : joueurs en (1.5, 1.5), un vættelin en (4.5, 1.5).
const MAP = [
  "##############################",
  "#P..w........................#",
  "#............................#",
  "##############################",
];
const zone = zoneFromMap("t", "Test", MAP, { w: "moss_wight" });

describe("partage d'une victoire en groupe", () => {
  function setup(rng: () => number) {
    const pm = new PartyManager();
    // Tirages forcés avant ceux de `rng` : le coup qui achève touche à coup sûr (jets de critique et de toucher à 0).
    const forced: number[] = [];
    const world = new World(zone, { rng: () => forced.shift() ?? rng(), partyOf: (id) => pm.partyOf(id)?.members ?? null });
    const add = (id: number) =>
      world.addPlayer({ characterId: id, name: `J${id}`, data: jobData("t", zone.playerSpawn, "archer", { ash_arrow: 1 }) });
    const [a, b, c] = [add(1), add(2), add(3)];
    const wight = world.allMonsters()[0] as Monster;
    const group = (...ids: string[]) => {
      for (const id of ids) {
        pm.invite(a.id, id, 0);
        pm.answer(id, a.id, true, 0);
      }
    };
    const kill = () => {
      wight.hp = 1;
      forced.push(0, 0);
      assert.equal(world.useSkill(a.id, "ash_arrow", wight.id), "ok");
      assert.equal(wight.hp, 0);
    };
    return { pm, world, a, b, c, wight, group, kill };
  }

  const wightType = MONSTER_TYPES_BY_ID.get("moss_wight")!;
  /** XP d'un vættelin pour un niveau 1, avant partage. */
  const baseXp = wightType.xp * xpFactor(1, wightType.level);

  it("XP : +25 % par membre proche en plus, puis parts égales ; la chasse compte pour chacun", () => {
    const { a, b, c, group, kill } = setup(() => 0.99);
    group(b.id, c.id);
    kill();
    const expected = Math.round((baseXp * 1.5) / 3);
    for (const p of [a, b, c]) {
      assert.equal(totalXp(p.data), expected, p.name);
      assert.equal(p.data.hunts.moss_wight?.kills, 1, p.name);
    }
  });

  it("trop loin ou mort : aucune part", () => {
    const { world, a, b, c, wight, group, kill } = setup(() => 0.99);
    group(b.id, c.id);
    c.hp = 0;
    c.respawnAt = world.time + 60;
    b.pos = { x: wight.pos.x + PARTY.shareRange + 1, y: 1.5 };
    kill();
    assert.equal(totalXp(a.data), Math.round(baseXp), "seul proche : XP entière");
    assert.equal(totalXp(b.data), 0);
    assert.equal(totalXp(c.data), 0);
    assert.deepEqual(world.sharers(a, wight).map((p) => p.id), [a.id]);
  });

  it("butin : chaque objet va à un membre proche tiré au sort", () => {
    // Aléa cyclique : tout tombe (valeurs basses) et les destinataires alternent.
    const seq = [0.001, 0.001, 0.001, 0.4, 0.001, 0.001, 0.7, 0.001, 0.001, 0.001];
    let i = 0;
    const { world, a, b, wight, group, kill } = setup(() => seq[i++ % seq.length]!);
    group(b.id);
    // Plusieurs victoires : le tirage du destinataire ne dépend pas de l'ordre exact des jets.
    for (let k = 0; k < 4; k++) {
      kill();
      wight.respawnAt = null;
      wight.hp = wight.maxHp;
      for (let t = 0; t < 20 * 10; t++) world.step(); // recharge de la Flèche de frêne (9 s)
    }
    const loot = world.drainOutbox().filter((o) => o.msg.t === "loot");
    const total = loot.reduce((n, o) => n + o.msg.items.length, 0);
    assert.ok(total > 0);
    assert.deepEqual(new Set(loot.map((o) => o.to)), new Set([a.id, b.id]), "les deux membres reçoivent des objets");
  });

  it("un monstre attribué à un coéquipier reste libre pour le groupe", () => {
    const { world, a, b, c, wight, group } = setup(() => 0.1);
    group(b.id);
    assert.equal(world.useSkill(b.id, "ash_arrow", wight.id), "ok");
    assert.ok(world.freeFor(wight, a));
    assert.ok(!world.freeFor(wight, c));
    assert.equal(world.chooseTarget(a)?.id, wight.id);
    assert.equal(world.chooseTarget(c), null);
  });
});

describe("groupes par la passerelle", () => {
  let server: GameServer;
  let port: number;
  const clients: TestClient[] = [];

  async function join(name: string) {
    const c = await TestClient.connect(port);
    clients.push(c);
    c.send({ t: "hello", protocol: PROTOCOL_VERSION, name });
    const welcome = await c.waitFor(is("welcome"));
    return { c, id: welcome.you };
  }

  const partyWith = (n: number) => (m: ServerMessage): m is Extract<ServerMessage, { t: "party" }> =>
    m.t === "party" && (m.party?.members.length ?? 0) === n;

  before(async () => {
    server = new GameServer({ port: 0, store: new MemoryCharacterStore(), logger: silentLogger, allowGuests: true, spawnMonsters: false });
    port = await server.start();
  });

  after(async () => {
    for (const c of clients) c.close();
    await server.stop();
  });

  it("inviter, accepter, voir le groupe, discuter, exclure, se déconnecter", async () => {
    const alice = await join("Alice");
    const bob = await join("Bob");
    const carl = await join("Carl");

    alice.c.send({ t: "party_invite", name: "bob" });
    const invite = await bob.c.waitFor(is("party_invite"));
    assert.equal(invite.from, "Alice");
    bob.c.send({ t: "party_answer", from: "Alice", accept: true });
    const state = await alice.c.waitFor(partyWith(2));
    assert.equal(state.party!.leader, alice.id);
    assert.deepEqual(state.party!.members.map((m) => m.name), ["Alice", "Bob"]);
    const bobView = state.party!.members[1]!;
    assert.equal(bobView.zone, "town");
    assert.ok(bobView.hp > 0 && bobView.hp === bobView.maxHp);
    await bob.c.waitFor(partyWith(2));

    // Refus : non-chef, invité inconnu.
    bob.c.send({ t: "party_invite", name: "Carl" });
    assert.equal((await bob.c.waitFor(is("rejected"))).reason, "not_party_leader");
    alice.c.send({ t: "party_invite", name: "Personne" });
    assert.equal((await alice.c.waitFor(is("rejected"))).reason, "player_not_found");

    // Invitation refusée : signalée à l'inviteur.
    alice.c.send({ t: "party_invite", name: "Carl" });
    await carl.c.waitFor(is("party_invite"));
    carl.c.send({ t: "party_answer", from: "Alice", accept: false });
    assert.equal((await alice.c.waitFor(is("party_declined"))).name, "Carl");

    // Canal de groupe : les membres seulement.
    bob.c.send({ t: "chat", channel: "party", text: "salut" });
    const chat = await alice.c.waitFor((m): m is Extract<ServerMessage, { t: "chat" }> => m.t === "chat" && m.channel === "party");
    assert.deepEqual(chat, { t: "chat", channel: "party", from: "Bob", text: "salut" });
    carl.c.send({ t: "chat", channel: "party", text: "moi aussi" });
    assert.equal((await carl.c.waitFor(is("rejected"))).reason, "no_party");
    assert.ok(!carl.c.received.some((m) => m.t === "chat" && m.channel === "party"));

    // Exclusion, puis le groupe à un membre est dissous.
    const fromIndex = bob.c.received.length;
    alice.c.send({ t: "party_kick", name: "Bob" });
    const kicked = await bob.c.waitFor(is("party"), { fromIndex });
    assert.equal(kicked.party, null);
    assert.equal((await alice.c.waitFor((m): m is Extract<ServerMessage, { t: "party" }> => m.t === "party" && m.party === null)).party, null);

    // Déconnexion : quitte le groupe.
    alice.c.send({ t: "party_invite", name: "Carl" });
    await carl.c.waitFor(is("party_invite"), { fromIndex: carl.c.received.length - 1 });
    carl.c.send({ t: "party_answer", from: "Alice", accept: true });
    await carl.c.waitFor(partyWith(2));
    const carlIndex = carl.c.received.length;
    alice.c.close();
    const after = await carl.c.waitFor(is("party"), { fromIndex: carlIndex });
    assert.equal(after.party, null);
  });
});
