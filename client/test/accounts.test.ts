import { describe, expect, it } from "vitest";
import { AccountApi, ApiError, apiBaseFor } from "../src/net/accounts";

class MemoryStore {
  readonly data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

function fakeFetch(routes: Record<string, (init: RequestInit) => [number, unknown]>): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    const path = `${init.method} ${new URL(url).pathname}`;
    const route = routes[path];
    if (!route) throw new Error(`route inattendue ${path}`);
    const [status, body] = route(init);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

describe("API des comptes", () => {
  it("adresse de l'API déduite de celle du WebSocket", () => {
    expect(apiBaseFor("wss://kmmorpg.fr/ws")).toBe("https://kmmorpg.fr/api");
    expect(apiBaseFor("ws://localhost:8080")).toBe("http://localhost:8080/api");
  });

  it("garde la session et le nom après la connexion, envoie la session ensuite", async () => {
    const store = new MemoryStore();
    let auth: string | null = null;
    const api = new AccountApi(
      "http://localhost:8080/api",
      store,
      fakeFetch({
        "POST /api/auth/login": (init) => {
          expect(JSON.parse(init.body as string)).toEqual({ username: "astrid", password: "secret-secret" });
          return [200, { session: "s1", username: "astrid", characters: [] }];
        },
        "GET /api/characters": (init) => {
          auth = (init.headers as Record<string, string>).Authorization ?? null;
          return [200, { characters: [{ id: 1, name: "Astrid", level: 1, job: "mage", zone: "town" }] }];
        },
      }),
    );
    expect(await api.login("astrid", "secret-secret")).toEqual([]);
    expect(api.session).toBe("s1");
    expect(api.username).toBe("astrid");
    expect([...store.data.values()]).not.toContain("secret-secret");
    expect((await api.characters())[0]!.name).toBe("Astrid");
    expect(auth).toBe("Bearer s1");
  });

  it("session refusée (401) : oubliée", async () => {
    const store = new MemoryStore();
    store.setItem("projet-mmo.account.http://x/api", "vieille");
    const api = new AccountApi("http://x/api", store, fakeFetch({ "GET /api/characters": () => [401, { error: "unauthorized", message: "expirée" }] }));
    await expect(api.characters()).rejects.toBeInstanceOf(ApiError);
    expect(api.session).toBeNull();
  });

  it("mauvais mot de passe actuel (403) : la session est gardée", async () => {
    const store = new MemoryStore();
    store.setItem("projet-mmo.account.http://x/api", "s1");
    const api = new AccountApi("http://x/api", store, fakeFetch({ "POST /api/auth/password": () => [403, { error: "wrong_password", message: "non" }] }));
    await expect(api.changePassword("faux", "nouveau-secret")).rejects.toMatchObject({ code: "wrong_password" });
    expect(api.session).toBe("s1");
  });

  it("serveur sans API (factice) : config nulle", async () => {
    const api = new AccountApi("http://x/api", new MemoryStore(), fakeFetch({}));
    expect(await api.config()).toBeNull();
  });
});
