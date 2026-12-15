/**
 * Tests d'intégration : vrai serveur WebSocket sur un port libre, stockage en mémoire.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PROTOCOL_VERSION } from "../../shared/protocol.ts";
import { config } from "../src/config.ts";
import { CloseCode, GameServer, silentLogger } from "../src/gateway.ts";
import { is, MemoryCharacterStore, TestClient } from "./helpers.ts";

describe("passerelle WebSocket", () => {
  let server: GameServer;
  let store: MemoryCharacterStore;
  let port: number;
  const clients: TestClient[] = [];

  async function join(name: string, token?: string) {
    const c = await TestClient.connect(port);
    clients.push(c);
    c.send(token ? { t: "hello", protocol: PROTOCOL_VERSION, name, token } : { t: "hello", protocol: PROTOCOL_VERSION, name });
    const welcome = await c.waitFor(is("welcome"));
    return { c, welcome };
  }

  before(async () => {
    store = new MemoryCharacterStore();
    server = new GameServer({ port: 0, store, logger: silentLogger, spawnMonsters: false });
    port = await server.start();
  });

  after(async () => {
    for (const c of clients) c.close();
    await server.stop();
  });

  it("poignée de main : welcome avec id, jeton et zone", async () => {
    const { welcome } = await join("Alice");
    assert.equal(welcome.protocol, PROTOCOL_VERSION);
    assert.match(welcome.you, /^p\d+$/);
    assert.ok(welcome.token.length >= 32);
    assert.equal(welcome.zone.tiles.length, welcome.zone.height);
  });

  it("refuse une mauvaise version de protocole et ferme", async () => {
    const c = await TestClient.connect(port);
    clients.push(c);
    c.send({ t: "hello", protocol: PROTOCOL_VERSION + 1, name: "Zed" });
    const err = await c.waitFor(is("error"));
    assert.equal(err.code, "protocol_mismatch");
    assert.equal(await c.waitClose(), CloseCode.protocolMismatch);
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

  it("deux clients se voient bouger, avec ackSeq", async () => {
    const a = await join("Ana");
    const b = await join("Ben");
    const idA = a.welcome.you;
    const idB = b.welcome.you;

    // Chacun voit l'autre dans les instantanés.
    const seen = await b.c.waitFor(
      (m): m is Extract<typeof m, { t: "snapshot" }> => m.t === "snapshot" && m.entities.some((e) => e.id === idA),
    );
    const startA = seen.entities.find((e) => e.id === idA)!.pos;
    await a.c.waitFor((m): m is Extract<typeof m, { t: "snapshot" }> => m.t === "snapshot" && m.entities.some((e) => e.id === idB));

    // A se déplace vers le bas (le point d'apparition a du sol en dessous).
    a.c.send({ t: "move", seq: 5, dir: { x: 0, y: 1 } });
    const moved = await b.c.waitFor(
      (m): m is Extract<typeof m, { t: "snapshot" }> =>
        m.t === "snapshot" && (m.entities.find((e) => e.id === idA)?.pos.y ?? 0) > startA.y + 0.3,
    );
    assert.ok(moved.entities.find((e) => e.id === idA)!.pos.y > startA.y);

    // A reçoit l'acquittement de son seq.
    const acked = await a.c.waitFor((m): m is Extract<typeof m, { t: "snapshot" }> => m.t === "snapshot" && m.ackSeq === 5);
    assert.equal(acked.ackSeq, 5);
    a.c.send({ t: "move", seq: 6, dir: { x: 0, y: 0 } });
  });

  it("chat de zone diffusé à tous", async () => {
    const a = await join("Cleo");
    const b = await join("Dan");
    a.c.send({ t: "chat", text: "bonjour" });
    const msg = await b.c.waitFor((m): m is Extract<typeof m, { t: "chat" }> => m.t === "chat" && m.text === "bonjour");
    assert.equal(msg.from, "Cleo");
  });

  it("reconnexion avec le jeton : même personnage, position conservée", async () => {
    const first = await join("Eve");
    const id = first.welcome.you;
    const token = first.welcome.token;
    first.c.send({ t: "move", seq: 1, dir: { x: 1, y: 0 } });
    await first.c.waitFor(
      (m): m is Extract<typeof m, { t: "snapshot" }> =>
        m.t === "snapshot" && (m.entities.find((e) => e.id === id)?.pos.x ?? 0) > 4.5,
    );
    first.c.send({ t: "move", seq: 2, dir: { x: 0, y: 0 } });
    await first.c.waitFor((m): m is Extract<typeof m, { t: "snapshot" }> => m.t === "snapshot" && m.ackSeq === 2);
    first.c.close();
    await first.c.waitClose();
    // Laisser la sauvegarde asynchrone se faire.
    await new Promise((r) => setTimeout(r, 50));

    const second = await join("NomIgnoré", token);
    assert.equal(second.welcome.you, id);
    const snap = await second.c.waitFor(
      (m): m is Extract<typeof m, { t: "snapshot" }> => m.t === "snapshot" && m.entities.some((e) => e.id === id),
    );
    const me = snap.entities.find((e) => e.id === id)!;
    assert.equal(me.name, "Eve", "le nom enregistré est conservé");
    assert.ok(me.pos.x > 4.5, `position restaurée, x = ${me.pos.x}`);
  });

  it("une seconde connexion avec le même jeton éjecte la première", async () => {
    const first = await join("Fay");
    const second = await join("Fay", first.welcome.token);
    assert.equal(second.welcome.you, first.welcome.you);
    assert.equal(await first.c.waitClose(), CloseCode.replaced);
  });

  it("jeton inconnu : nouveau personnage avec un nouveau jeton", async () => {
    const { welcome } = await join("Gus", "jeton-inexistant");
    assert.notEqual(welcome.token, "jeton-inexistant");
  });

  it("limitation de débit : rate_limited au-delà de la rafale", async () => {
    const { c } = await join("Spam");
    for (let i = 0; i < config.rateLimit.burst + 10; i++) c.send({ t: "ping", clientTime: i });
    const err = await c.waitFor(is("error"));
    assert.equal(err.code, "rate_limited");
  });
});
