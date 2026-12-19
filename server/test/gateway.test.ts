/**
 * Tests d'intégration : vrai serveur WebSocket sur un port libre, stockage en mémoire.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { CLOSE_CODES, JOBS, LIMITS, PROTOCOL_VERSION, type BaseClass, type ServerMessage } from "../../shared/protocol.ts";
import { STARTER_POTION, STARTER_POTION_COUNT } from "../src/character.ts";
import { SKILLS } from "../src/content/skills.ts";
import { GameServer, silentLogger } from "../src/gateway.ts";
import { zoneFromMap } from "../src/zone.ts";
import { is, MemoryCharacterStore, TestClient } from "./helpers.ts";

type Snapshot = Extract<ServerMessage, { t: "snapshot" }>;
type Self = Extract<ServerMessage, { t: "self" }>;

describe("passerelle WebSocket", () => {
  let server: GameServer;
  let store: MemoryCharacterStore;
  let port: number;
  const clients: TestClient[] = [];

  async function join(name: string, token?: string, job?: BaseClass) {
    const c = await TestClient.connect(port);
    clients.push(c);
    c.send({ t: "hello", protocol: PROTOCOL_VERSION, name, ...(token ? { token } : {}), ...(job ? { job } : {}) });
    const welcome = await c.waitFor(is("welcome"));
    return { c, welcome };
  }

  before(async () => {
    store = new MemoryCharacterStore();
    server = new GameServer({ port: 0, store, logger: silentLogger, allowGuests: true, spawnMonsters: false });
    port = await server.start();
  });

  after(async () => {
    for (const c of clients) c.close();
    await server.stop();
  });

  it("welcome : id, jeton, zone, compétences, état propre et inventaire", async () => {
    const { welcome } = await join("Alice");
    assert.equal(welcome.protocol, PROTOCOL_VERSION);
    assert.match(welcome.you, /^p\d+$/);
    assert.ok(welcome.token.length >= 32);
    assert.equal(welcome.zone.id, "town");
    assert.equal(welcome.zone.tiles.length, welcome.zone.height);
    // Contrat 2.11 : toutes les compétences des 18 arbres, et l'attaque normale.
    assert.equal(welcome.skills.length, SKILLS.length);
    for (const job of JOBS) assert.ok(welcome.skills.some((s) => s.tree === job), job);
    assert.equal(welcome.self.level, 1);
    assert.equal(welcome.self.job, "guardian", "classe par défaut");
    assert.equal(welcome.self.jobLevel, 1);
    assert.deepEqual(welcome.self.jobs, { guardian: 1 });
    assert.ok(welcome.self.xpToNext > 0);
    assert.deepEqual(welcome.self.autoCombat, {
      enabled: false,
      config: { skillOrder: [], supportOrder: [], targets: "all", potionBelowPct: null, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: ["poison", "silence", "blind", "confusion", "curse"], bosses: "avoid" },
      target: null,
    });
    // Potions basiques de départ.
    assert.deepEqual(welcome.inventory.map((i) => [i.def, i.quantity]), [[STARTER_POTION, STARTER_POTION_COUNT]]);
    // Contrat 2.1 : types de monstres, taille d'inventaire, descriptions.
    // On démarre en ville, zone sûre : aucun type de monstre.
    assert.deepEqual(welcome.zone.monsterTypes, []);
    assert.equal(welcome.inventorySize, 100);
    assert.ok(welcome.skills.every((s) => s.levels.every((l) => l.description.length > 0)));
    // Contrat 2.7 : attributs à 1, 48 points, stats dérivées.
    assert.deepEqual(welcome.self.attributes, { str: 1, agi: 1, vit: 1, int: 1, dex: 1, luk: 1 });
    assert.equal(welcome.self.unspentPoints, 48);
    assert.ok(welcome.self.derived.maxHp > 0 && welcome.self.derived.aspd > 0);
    assert.equal(welcome.self.casting, null);
    assert.equal(welcome.self.sitting, false);
    assert.deepEqual(welcome.self.buffs, []);
    assert.equal(welcome.self.inCombat, false);
    assert.equal(welcome.self.globalCooldownUntil, 0);
  });

  it("refuse une mauvaise version de protocole et ferme (4001)", async () => {
    const c = await TestClient.connect(port);
    clients.push(c);
    c.send({ t: "hello", protocol: PROTOCOL_VERSION + 1, name: "Zed" });
    const err = await c.waitFor(is("error"));
    assert.equal(err.code, "protocol_mismatch");
    assert.equal(await c.waitClose(), CLOSE_CODES.protocolMismatch);
  });

  it("répond bad_message à un message invalide ou envoyé avant hello", async () => {
    const c = await TestClient.connect(port);
    clients.push(c);
    c.sendRaw("{pas du json");
    assert.equal((await c.waitFor(is("error"))).code, "bad_message");
    c.send({ t: "ping", clientTime: 1 });
    assert.equal((await c.waitFor(is("error"), { fromIndex: 1 })).code, "bad_message");
  });

  it("ping / pong", async () => {
    const { c } = await join("Pinger");
    c.send({ t: "ping", clientTime: 1234 });
    const pong = await c.waitFor(is("pong"));
    assert.equal(pong.clientTime, 1234);
    assert.ok(pong.serverTime > 0);
  });

  it("instantanés avec serverTime, déplacements et ackSeq", async () => {
    const a = await join("Ana");
    const b = await join("Ben");
    const idA = a.welcome.you;

    const seen = await b.c.waitFor((m): m is Snapshot => m.t === "snapshot" && m.entities.some((e) => e.id === idA));
    assert.ok(Math.abs(seen.serverTime - Date.now()) < 5000);
    const startA = seen.entities.find((e) => e.id === idA)!.pos;
    // Un move par tick, comme le client : 8 ticks vers la droite (le sol est libre à droite du point d'apparition).
    for (let s = 1; s <= 8; s++) a.c.send({ t: "move", seq: s, dir: { x: 1, y: 0 } });
    a.c.send({ t: "move", seq: 9, dir: { x: 0, y: 0 } });
    const acked = await a.c.waitFor((m): m is Snapshot => m.t === "snapshot" && m.ackSeq === 9);
    const endA = acked.entities.find((e) => e.id === idA)!.pos;
    assert.ok(Math.abs(endA.x - (startA.x + 8 * 0.2)) < 1e-3, `x = ${endA.x}`);
    await b.c.waitFor((m): m is Snapshot => m.t === "snapshot" && (m.entities.find((e) => e.id === idA)?.pos.x ?? 0) > startA.x + 1);
  });

  it("chat de zone et chat global, avec leur canal", async () => {
    const a = await join("Cleo");
    const b = await join("Dan");
    a.c.send({ t: "chat", channel: "zone", text: "bonjour" });
    const z = await b.c.waitFor((m): m is Extract<ServerMessage, { t: "chat" }> => m.t === "chat" && m.text === "bonjour");
    assert.deepEqual(z, { t: "chat", channel: "zone", from: "Cleo", text: "bonjour" });
    a.c.send({ t: "chat", channel: "global", text: "à tous" });
    const g = await b.c.waitFor((m): m is Extract<ServerMessage, { t: "chat" }> => m.t === "chat" && m.text === "à tous");
    assert.equal(g.channel, "global");
  });

  it("rejected avec raison pour une intention refusée", async () => {
    const { c } = await join("Rex");
    c.send({ t: "use_skill", skill: "mist_piercer", target: null });
    assert.deepEqual(await c.waitFor(is("rejected")), { t: "rejected", action: "use_skill", reason: "not_unlocked" });
    c.send({ t: "raise_attribute", attribute: "str", amount: 40 });
    const r2 = await c.waitFor((m): m is Extract<ServerMessage, { t: "rejected" }> => m.t === "rejected" && m.action === "raise_attribute");
    assert.equal(r2.reason, "not_enough_points");
    c.send({ t: "move_to", pos: { x: 0.5, y: 0.5 } });
    const r3 = await c.waitFor((m): m is Extract<ServerMessage, { t: "rejected" }> => m.t === "rejected" && m.action === "move_to");
    assert.equal(r3.reason, "unreachable");
    c.send({ t: "focus", target: "m999" });
    const r4 = await c.waitFor((m): m is Extract<ServerMessage, { t: "rejected" }> => m.t === "rejected" && m.action === "focus");
    assert.equal(r4.reason, "invalid_target");
  });

  it("hello.job : classe de départ choisie à la création", async () => {
    const { welcome } = await join("Hild", undefined, "mage");
    assert.equal(welcome.self.job, "mage");
    assert.equal(welcome.self.skills.evolution, null);
  });

  it("set_build, reset_attributes, evolve, learn_skill, reset_skills : refus et self ; build hors bornes = bad_message", async () => {
    const { c } = await join("Sigrun", undefined, "support");
    c.send({ t: "set_build", build: 2 });
    await c.waitFor((m): m is Self => m.t === "self" && m.self.build === 2 && m.self.job === "support");
    c.send({ t: "raise_attribute", attribute: "int", amount: 3 });
    await c.waitFor((m): m is Self => m.t === "self" && m.self.attributes.int === 4);
    c.send({ t: "reset_attributes" });
    await c.waitFor((m): m is Self => m.t === "self" && m.self.attributes.int === 1);
    c.send({ t: "evolve", job: "vargr" });
    const r1 = await c.waitFor((m): m is Extract<ServerMessage, { t: "rejected" }> => m.t === "rejected" && m.action === "evolve");
    assert.equal(r1.reason, "not_unlocked");
    c.send({ t: "learn_skill", skill: "ash_arrow" });
    const r2 = await c.waitFor((m): m is Extract<ServerMessage, { t: "rejected" }> => m.t === "rejected" && m.action === "learn_skill");
    assert.equal(r2.reason, "invalid_skill");
    c.send({ t: "reset_skills", tree: "evolution" });
    const r3 = await c.waitFor((m): m is Extract<ServerMessage, { t: "rejected" }> => m.t === "rejected" && m.action === "reset_skills");
    assert.equal(r3.reason, "invalid_skill");
    let before = c.received.length;
    c.sendRaw(JSON.stringify({ t: "set_build", build: 3 }));
    assert.equal((await c.waitFor(is("error"), { fromIndex: before })).code, "bad_message");
    before = c.received.length;
    c.sendRaw(JSON.stringify({ t: "set_job", job: "thief" }));
    assert.equal((await c.waitFor(is("error"), { fromIndex: before })).code, "bad_message", "set_job n'existe plus");
  });

  it("auto_toggle et auto_config renvoient l'état propre ; conservés à la reconnexion", async () => {
    const first = await join("Ivy");
    // Compétences non apprises (métier 1) : retirées de la barre par le serveur.
    first.c.send({ t: "auto_config", config: { skillOrder: ["frost_volley", "ash_arrow"], supportOrder: ["skadi_focus"], targets: ["rime_boar"], potionBelowPct: 30, restBelowPct: null, hunt: { mode: "radius", tiles: 8 }, cureAilments: [], bosses: "focus" } });
    first.c.send({ t: "auto_toggle", enabled: true });
    const self = await first.c.waitFor((m): m is Self => m.t === "self" && m.self.autoCombat.enabled);
    assert.deepEqual(self.self.autoCombat.config, { skillOrder: [], supportOrder: [], targets: ["rime_boar"], potionBelowPct: 30, restBelowPct: null, hunt: { mode: "radius", tiles: 8 }, cureAilments: [], bosses: "focus" });
    first.c.close();
    await first.c.waitClose();
    await new Promise((r) => setTimeout(r, 50));
    const second = await join("Ivy", first.welcome.token);
    assert.equal(second.welcome.self.autoCombat.enabled, true);
    assert.deepEqual(second.welcome.self.autoCombat.config.targets, ["rime_boar"]);
  });

  it("reconnexion avec le jeton : même personnage, position conservée", async () => {
    const first = await join("Eve");
    const id = first.welcome.you;
    for (let s = 1; s <= 10; s++) first.c.send({ t: "move", seq: s, dir: { x: 1, y: 0 } });
    first.c.send({ t: "move", seq: 11, dir: { x: 0, y: 0 } });
    const acked = await first.c.waitFor((m): m is Snapshot => m.t === "snapshot" && m.ackSeq === 11);
    const x = acked.entities.find((e) => e.id === id)!.pos.x;
    first.c.close();
    await first.c.waitClose();
    await new Promise((r) => setTimeout(r, 50));

    const second = await join("NomIgnoré", first.welcome.token);
    assert.equal(second.welcome.you, id);
    const snap = await second.c.waitFor((m): m is Snapshot => m.t === "snapshot" && m.entities.some((e) => e.id === id));
    const me = snap.entities.find((e) => e.id === id)!;
    assert.equal(me.name, "Eve", "le nom enregistré est conservé");
    assert.ok(Math.abs(me.pos.x - x) < 1e-3, `position restaurée, x = ${me.pos.x}`);
  });

  it("une seconde connexion avec le même jeton éjecte la première (4003)", async () => {
    const first = await join("Fay");
    const second = await join("Fay", first.welcome.token);
    assert.equal(second.welcome.you, first.welcome.you);
    assert.equal(await first.c.waitClose(), CLOSE_CODES.connectedElsewhere);
  });

  it("jeton inconnu : nouveau personnage avec un nouveau jeton", async () => {
    const { welcome } = await join("Gus", "jeton-inexistant");
    assert.notEqual(welcome.token, "jeton-inexistant");
  });

  it("limitation de débit : rate_limited avec retryAfterMs", async () => {
    const { c } = await join("Spam");
    for (let i = 0; i < LIMITS.messagesBurst + 10; i++) c.send({ t: "ping", clientTime: i });
    const err = await c.waitFor(is("error"));
    assert.equal(err.code, "rate_limited");
    assert.ok(err.retryAfterMs !== undefined && err.retryAfterMs > 0 && err.retryAfterMs <= 1000);
  });

  it("chat trop rapide : rate_limited avec retryAfterMs", async () => {
    const { c } = await join("Bavard");
    for (let i = 0; i < LIMITS.chatBurst + 1; i++) c.send({ t: "chat", channel: "zone", text: `m${i}` });
    const err = await c.waitFor(is("error"));
    assert.equal(err.code, "rate_limited");
    assert.ok(err.retryAfterMs! > 0);
  });
});

describe("boucle de ticks", () => {
  it("rattrape le temps réel : environ 20 ticks par seconde", async () => {
    const server = new GameServer({ port: 0, store: new MemoryCharacterStore(), logger: silentLogger, allowGuests: true, spawnMonsters: false });
    await server.start();
    const t0 = performance.now();
    const tick0 = server.world.tick;
    await new Promise((r) => setTimeout(r, 1000));
    const elapsed = (performance.now() - t0) / 1000;
    const ticks = server.world.tick - tick0;
    await server.stop();
    const expected = elapsed * 20;
    assert.ok(Math.abs(ticks - expected) <= 2, `${ticks} ticks en ${elapsed.toFixed(3)} s (attendu ${expected.toFixed(1)})`);
  });
});

describe("intégration : auto-combat", () => {
  it("un joueur active l'auto et gagne XP et butin sans rien envoyer d'autre", async () => {
    // Petite zone : un vættelin à quelques tuiles du point d'apparition.
    const zone = zoneFromMap("arena", "Arène", ["##########", "#P.....w.#", "#........#", "##########"], { w: "moss_wight" });
    const store = new MemoryCharacterStore();
    // Aléa alterné 0,3 / 0,1 : 0,3 laisse le joueur toucher (un aléa toujours bas le ferait toujours rater,
    // attributs à 1), 0,1 fait tomber la mousse-lueur (17,5 % depuis les taux par palier du 19/12/2026).
    let draw = 0;
    const rng = (): number => (draw++ % 2 ? 0.1 : 0.3);
    const server = new GameServer({ port: 0, store, logger: silentLogger, allowGuests: true, zone, rng, manualTicks: true });
    const p = await server.start();
    const c = await TestClient.connect(p);
    try {
      c.send({ t: "hello", protocol: PROTOCOL_VERSION, name: "Idle" });
      const welcome = await c.waitFor(is("welcome"));
      c.send({ t: "auto_toggle", enabled: true });
      // Laisser le serveur traiter le message, puis faire tourner 90 s de jeu (personnage de niveau 1,
      // attributs à 1 et sans arme : il frappe peu fort).
      await new Promise((r) => setTimeout(r, 50));
      for (let i = 0; i < 20 * 90; i++) server.runTick();

      const self = await c.waitFor((m): m is Self => m.t === "self" && m.self.xp > 0);
      assert.ok(self.self.xp > 0);
      const loot = await c.waitFor(is("loot"));
      assert.ok(loot.items.length > 0);
      const inv = await c.waitFor(is("inventory"));
      assert.ok(inv.items.length > 0);
      const kinds = c.received.filter((m): m is Extract<ServerMessage, { t: "event" }> => m.t === "event").map((e) => e.kind);
      assert.ok(kinds.includes("skill") && kinds.includes("damage") && kinds.includes("death"));
      // La progression est sauvegardée à la déconnexion.
      c.close();
      await c.waitClose();
      await new Promise((r) => setTimeout(r, 50));
      const saved = store.byId(Number(welcome.you.slice(1)))!;
      assert.ok(saved.data.xp > 0);
      assert.ok(saved.data.inventory.length > 0);
    } finally {
      c.close();
      await server.stop();
    }
  });
});

describe("intégration : portes entre zones", () => {
  it("entrer dans une porte fait changer de zone ; chat de zone et instantanés suivent ; la zone est sauvegardée", async () => {
    // Deux salles reliées : la porte 1 de A mène à la porte 1 de B, et inversement.
    const a = zoneFromMap("a", "Salle A", ["#####", "#P..1", "#####"], {}, { "1": { to: "b", arrival: "1" } });
    const b = zoneFromMap("b", "Salle B", ["#####", "1..P#", "#####"], {}, { "1": { to: "a", arrival: "1" } });
    const store = new MemoryCharacterStore();
    const server = new GameServer({ port: 0, store, logger: silentLogger, allowGuests: true, zones: [a, b], manualTicks: true });
    const port = await server.start();
    const walker = await TestClient.connect(port);
    const stayer = await TestClient.connect(port);
    try {
      walker.send({ t: "hello", protocol: PROTOCOL_VERSION, name: "Walker" });
      const welcome = await walker.waitFor(is("welcome"));
      stayer.send({ t: "hello", protocol: PROTOCOL_VERSION, name: "Stayer" });
      await stayer.waitFor(is("welcome"));
      assert.equal(welcome.zone.id, "a");
      // Vers l'est jusqu'à la porte (x = 4).
      // Par petits paquets, pour rester sous la limite de débit.
      for (let seq = 1; seq <= 24; seq += 4) {
        for (let k = 0; k < 4; k++) walker.send({ t: "move", seq: seq + k, dir: { x: 1, y: 0 } });
        await new Promise((r) => setTimeout(r, 30));
        for (let i = 0; i < 4; i++) server.runTick();
        if (walker.received.some((m) => m.t === "zone_change")) break;
      }
      const change = await walker.waitFor(is("zone_change"));
      assert.equal(change.zone.id, "b");
      // Arrivée à côté de la porte 1 de B (x = 1.5), pas dessus (sinon on repartirait aussitôt) ;
      // les `move` encore en file continuent vers l'est.
      const before = walker.received.length;
      for (let i = 0; i < 2; i++) server.runTick();
      const snap = await walker.waitFor(is("snapshot"), { fromIndex: before });
      const me = snap.entities.find((e) => e.id === welcome.you)!;
      assert.equal(me.pos.y, 1.5);
      assert.ok(me.pos.x >= 1.5 && me.pos.x < 2.5, `x = ${me.pos.x}`);
      assert.ok(snap.entities.some((e) => e.kind === "gate" && e.gateTo === "a" && e.name === "Vers Salle A"), "la porte est visible");
      assert.ok(!snap.entities.some((e) => e.name === "Stayer"), "l'autre zone n'est pas dans l'instantané");
      // Le chat de zone ne traverse pas les zones ; le global, si.
      stayer.send({ t: "chat", channel: "zone", text: "ici A" });
      stayer.send({ t: "chat", channel: "global", text: "à tous" });
      await stayer.waitFor((m): m is Extract<ServerMessage, { t: "chat" }> => m.t === "chat" && m.channel === "global");
      await walker.waitFor((m): m is Extract<ServerMessage, { t: "chat" }> => m.t === "chat" && m.channel === "global");
      assert.ok(!walker.received.some((m) => m.t === "chat" && m.channel === "zone"));
      walker.close();
      await walker.waitClose();
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(store.byId(Number(welcome.you.slice(1)))!.data.zone, "b");
    } finally {
      walker.close();
      stayer.close();
      await server.stop();
    }
  });
});
