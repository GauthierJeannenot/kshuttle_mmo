/**
 * Tests de l'API des comptes : vrai serveur HTTP + WebSocket, stockage en mémoire, vérification
 * Google simulée (un faux jeton « ok:<sub> » est accepté).
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { CLOSE_CODES, PROTOCOL_VERSION } from "../../shared/protocol.ts";
import type { VerifiedIdentity } from "../src/accounts.ts";
import { GameServer, silentLogger } from "../src/gateway.ts";
import { is, MemoryCharacterStore, TestClient } from "./helpers.ts";

const fakeVerify = async (credential: string): Promise<VerifiedIdentity | null> =>
  credential.startsWith("ok:") ? { provider: "google", subject: credential.slice(3), email: `${credential.slice(3)}@exemple.fr` } : null;

describe("comptes Google", () => {
  let server: GameServer;
  let store: MemoryCharacterStore;
  let port: number;
  const clients: TestClient[] = [];

  async function api(method: string, path: string, body?: unknown, session?: string) {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(session ? { Authorization: `Bearer ${session}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  }

  async function login(sub: string): Promise<string> {
    const r = await api("POST", "/api/auth/google", { credential: `ok:${sub}` });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.session as string;
  }

  async function connect(): Promise<TestClient> {
    const c = await TestClient.connect(port);
    clients.push(c);
    return c;
  }

  before(async () => {
    store = new MemoryCharacterStore();
    server = new GameServer({
      port: 0,
      store,
      logger: silentLogger,
      spawnMonsters: false,
      accounts: { store, googleClientId: "client-test", verifyGoogle: fakeVerify, rate: { perSecond: 100, burst: 1000 } },
    });
    port = await server.start();
  });

  after(async () => {
    for (const c of clients) c.close();
    await server.stop();
  });

  it("config : identifiant client Google, un personnage par compte, pas d'invité", async () => {
    const r = await api("GET", "/api/config");
    assert.deepEqual(r.body, { googleClientId: "client-test", maxCharacters: 1, guests: false });
  });

  it("jeton Google refusé : 401", async () => {
    const r = await api("POST", "/api/auth/google", { credential: "faux" });
    assert.equal(r.status, 401);
    assert.equal(r.body.error, "invalid_credential");
  });

  it("routes du compte sans session : 401", async () => {
    assert.equal((await api("GET", "/api/characters")).status, 401);
    assert.equal((await api("GET", "/api/characters", undefined, "inconnue")).status, 401);
  });

  it("hello sans jeton de compte : unauthorized puis fermeture 4007", async () => {
    const c = await connect();
    c.send({ t: "hello", protocol: PROTOCOL_VERSION, name: "Intrus" });
    const err = await c.waitFor(is("error"));
    assert.equal(err.code, "unauthorized");
    assert.equal(await c.waitClose(), CLOSE_CODES.unauthorized);
  });

  it("création, jeton de jeu, entrée en jeu ; un seul personnage par compte", async () => {
    const session = await login("alice");
    assert.deepEqual((await api("GET", "/api/characters", undefined, session)).body.characters, []);

    assert.equal((await api("POST", "/api/characters", { name: "x", job: "mage" }, session)).body.error, "bad_name");
    assert.equal((await api("POST", "/api/characters", { name: "Astrid", job: "roi" }, session)).body.error, "bad_job");

    const created = await api("POST", "/api/characters", { name: "Astrid", job: "mage" }, session);
    assert.equal(created.status, 200);
    const id = created.body.id as number;
    assert.deepEqual(created.body.characters, [{ id, name: "Astrid", level: 1, job: "mage", zone: "town" }]);

    const second = await api("POST", "/api/characters", { name: "Bjorn", job: "archer" }, session);
    assert.equal(second.status, 409);
    assert.equal(second.body.error, "account_full");

    const tok = await api("POST", `/api/characters/${id}/token`, undefined, session);
    assert.equal(tok.status, 200);
    const c = await connect();
    c.send({ t: "hello", protocol: PROTOCOL_VERSION, name: "ignoré", token: tok.body.token });
    const welcome = await c.waitFor(is("welcome"));
    assert.equal(welcome.self.job, "mage");
    c.close();

    // Même compte Google, nouvelle session : retrouve le même personnage.
    const again = await login("alice");
    assert.equal((await api("GET", "/api/characters", undefined, again)).body.characters[0].name, "Astrid");
  });

  it("le personnage d'un autre compte n'est pas jouable", async () => {
    const alice = await login("alice");
    const id = (await api("GET", "/api/characters", undefined, alice)).body.characters[0].id;
    const bob = await login("bob");
    assert.equal((await api("POST", `/api/characters/${id}/token`, undefined, bob)).status, 404);
  });

  it("déconnexion : session et jetons de jeu invalidés", async () => {
    const session = await login("carla");
    const { id } = (await api("POST", "/api/characters", { name: "Carla", job: "thief" }, session)).body;
    const { token } = (await api("POST", `/api/characters/${id}/token`, undefined, session)).body;
    await api("POST", "/api/auth/logout", undefined, session);
    assert.equal((await api("GET", "/api/characters", undefined, session)).status, 401);
    const c = await connect();
    c.send({ t: "hello", protocol: PROTOCOL_VERSION, name: "Carla", token });
    assert.equal(await c.waitClose(), CLOSE_CODES.unauthorized);
  });

  it("CORS : pré-vérification acceptée", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/characters`, { method: "OPTIONS" });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
  });
});
