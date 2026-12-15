import { describe, expect, it } from "vitest";
import { resolveServerUrl, DEFAULT_SERVER_URL } from "../src/config";
import { loadSession, saveSession, forgetSession, type KeyValueStore } from "../src/storage";
import { screenDirFromKeys } from "../src/game/input";
import { validateName } from "../src/ui/login";

class MemoryStore implements KeyValueStore {
  data = new Map<string, string>();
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

describe("configuration", () => {
  it("priorité : ?server, puis variable Vite, puis défaut", () => {
    expect(resolveServerUrl("?server=ws://a:1", "ws://b:2")).toBe("ws://a:1");
    expect(resolveServerUrl("", "ws://b:2")).toBe("ws://b:2");
    expect(resolveServerUrl("", undefined)).toBe(DEFAULT_SERVER_URL);
  });
});

describe("mémorisation de session", () => {
  it("par URL de serveur", () => {
    const store = new MemoryStore();
    saveSession(store, "ws://a", { name: "Alix", token: "t1" });
    expect(loadSession(store, "ws://a")).toEqual({ name: "Alix", token: "t1" });
    expect(loadSession(store, "ws://b")).toBeNull();
    forgetSession(store, "ws://a");
    expect(loadSession(store, "ws://a")).toBeNull();
  });
  it("résiste à une valeur corrompue", () => {
    const store = new MemoryStore();
    store.setItem("projet-mmo.session.ws://a", "{corrompu");
    expect(loadSession(store, "ws://a")).toBeNull();
  });
});

describe("clavier", () => {
  it("ZQSD (codes physiques) et flèches", () => {
    expect(screenDirFromKeys(new Set(["KeyW"]))).toEqual({ x: 0, y: 1 });
    expect(screenDirFromKeys(new Set(["ArrowLeft", "KeyS"]))).toEqual({ x: -1, y: -1 });
    expect(screenDirFromKeys(new Set(["KeyA", "KeyD"]))).toEqual({ x: 0, y: 0 });
  });
});

describe("nom", () => {
  it("valide la longueur", () => {
    expect(validateName(" a ")).not.toBeNull();
    expect(validateName("Alix")).toBeNull();
    expect(validateName("x".repeat(21))).not.toBeNull();
  });
});
