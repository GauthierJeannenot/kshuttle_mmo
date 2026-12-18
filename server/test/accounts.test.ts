/**
 * Tests de l'API des comptes : vrai serveur HTTP + WebSocket, stockage en mémoire, comptes créés
 * directement dans le stockage (comme le fait la commande d'administration).
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { CLOSE_CODES, PROTOCOL_VERSION } from "../../shared/protocol.ts";
import { GameServer, silentLogger } from "../src/gateway.ts";
import { hashPassword, normalizeUsername, passwordProblem } from "../src/passwords.ts";
import { is, MemoryCharacterStore, TestClient } from "./helpers.ts";

const PASSWORD = "cheval-de-bois";

describe("règles des comptes", () => {
  it("nom de compte : 3 à 20 caractères a-z 0-9 - _, mis en minuscules", () => {
    assert.equal(normalizeUsername("  Astrid_42 "), "astrid_42");
    assert.equal(normalizeUsername("ab"), null);
    assert.equal(normalizeUsername("a".repeat(21)), null);
    assert.equal(normalizeUsername("åsa"), null);
    assert.equal(normalizeUsername("deux mots"), null);
    assert.equal(normalizeUsername(42), null);
  });

  it("mot de passe : au moins 8 caractères, sans règle de composition", () => {
    assert.equal(passwordProblem("aaaaaaaa"), null);
    assert.ok(passwordProblem("court"));
    assert.ok(passwordProblem("x".repeat(129)));
    assert.equal(passwordProblem("ééééééé"), passwordProblem("court"), "compte les caractères, pas les octets");
  });
});

describe("comptes par nom et mot de passe", () => {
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

  /** Crée le compte au besoin (comme la commande d'administration) puis se connecte. */
  async function login(username: string, password = PASSWORD): Promise<string> {
    if (!(await store.findLogin(username))) await store.createAccount(username, await hashPassword(PASSWORD));
    const r = await api("POST", "/api/auth/login", { username, password });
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
      accounts: { store, rate: { perSecond: 100, burst: 1000 }, lockout: { maxFailures: 3, lockMs: 60_000 } },
    });
    port = await server.start();
  });

  after(async () => {
    for (const c of clients) c.close();
    await server.stop();
  });

  it("config : un personnage par compte, pas d'invité", async () => {
    const r = await api("GET", "/api/config");
    assert.deepEqual(r.body, { maxCharacters: 1, guests: false });
  });

  it("l'ancienne route Google n'existe plus", async () => {
    // Route inconnue : sans session, refusée comme toute route protégée.
    assert.equal((await api("POST", "/api/auth/google", { credential: "x" })).status, 401);
  });

  it("nom inconnu ou mauvais mot de passe : même réponse 401", async () => {
    await store.createAccount("dora", await hashPassword(PASSWORD));
    const unknown = await api("POST", "/api/auth/login", { username: "personne", password: PASSWORD });
    const wrong = await api("POST", "/api/auth/login", { username: "dora", password: "pas-le-bon" });
    assert.equal(unknown.status, 401);
    assert.deepEqual(wrong.body, unknown.body);
    assert.equal((await api("POST", "/api/auth/login", { username: "dora" })).status, 400);
  });

  it("nom sans distinction de casse ; connexion renvoie le nom du compte", async () => {
    await login("erik");
    const r = await api("POST", "/api/auth/login", { username: " ERIK ", password: PASSWORD });
    assert.equal(r.status, 200);
    assert.equal(r.body.username, "erik");
    assert.equal((await api("GET", "/api/characters", undefined, r.body.session)).body.username, "erik");
  });

  it("blocage après trop de mauvais mots de passe, même avec le bon ensuite", async () => {
    await store.createAccount("freya", await hashPassword(PASSWORD));
    for (let i = 0; i < 3; i++) {
      assert.equal((await api("POST", "/api/auth/login", { username: "freya", password: "mauvais!" })).status, 401);
    }
    const locked = await api("POST", "/api/auth/login", { username: "freya", password: PASSWORD });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.error, "account_locked");
    // Fin du blocage : le bon mot de passe passe de nouveau.
    const id = (await store.findLogin("freya"))!.accountId;
    store.accounts.get(id)!.lockedUntil = new Date(Date.now() - 1);
    assert.equal((await api("POST", "/api/auth/login", { username: "freya", password: PASSWORD })).status, 200);
  });

  it("changement de mot de passe : ancien refusé, autres sessions fermées", async () => {
    const first = await login("gunnar");
    const other = await login("gunnar");
    assert.equal((await api("POST", "/api/auth/password", { current: "faux-faux", next: "nouveau-secret" }, first)).status, 403);
    assert.equal((await api("POST", "/api/auth/password", { current: PASSWORD, next: "court" }, first)).body.error, "weak_password");
    assert.equal((await api("POST", "/api/auth/password", { current: PASSWORD, next: "nouveau-secret" })).status, 401);

    const ok = await api("POST", "/api/auth/password", { current: PASSWORD, next: "nouveau-secret" }, first);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await api("GET", "/api/characters", undefined, first)).status, 200, "la session courante reste ouverte");
    assert.equal((await api("GET", "/api/characters", undefined, other)).status, 401, "les autres sessions sont fermées");
    assert.equal((await api("POST", "/api/auth/login", { username: "gunnar", password: PASSWORD })).status, 401);
    assert.equal((await api("POST", "/api/auth/login", { username: "gunnar", password: "nouveau-secret" })).status, 200);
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

    // Même compte, nouvelle session : retrouve le même personnage.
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
