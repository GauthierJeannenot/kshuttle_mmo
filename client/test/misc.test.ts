import { describe, expect, it } from "vitest";
import { LIMITS } from "../../shared/protocol";
import { resolveServerUrl, DEFAULT_SERVER_URL } from "../src/config";
import { WallClock } from "../src/game/clock";
import { screenToWorldDir } from "../src/game/direction";
import { FocusController } from "../src/game/focus";
import { screenDirFromKeys } from "../src/game/input";
import { fitScale, mapToWorld, worldToMap } from "../src/game/map";
import { cleanChat, cleanText, TokenBucket, validateName } from "../src/game/text";
import { closeText } from "../src/net/connection";
import { loadSession, saveSession, forgetSession, type KeyValueStore } from "../src/storage";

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

describe("clavier et direction", () => {
  it("ZQSD (codes physiques) et flèches", () => {
    expect(screenDirFromKeys(new Set(["KeyW"]))).toEqual({ x: 0, y: 1 });
    expect(screenDirFromKeys(new Set(["ArrowLeft", "KeyS"]))).toEqual({ x: -1, y: -1 });
    expect(screenDirFromKeys(new Set(["KeyA", "KeyD"]))).toEqual({ x: 0, y: 0 });
  });
  it("haut de l'écran = (-1, -1) normalisé, droite = (1, -1), norme ≤ 1", () => {
    const up = screenToWorldDir({ x: 0, y: 1 });
    expect(up.x).toBeCloseTo(-Math.SQRT1_2);
    expect(up.y).toBeCloseTo(-Math.SQRT1_2);
    const right = screenToWorldDir({ x: 1, y: 0 });
    expect(right.x).toBeCloseTo(Math.SQRT1_2);
    expect(right.y).toBeCloseTo(-Math.SQRT1_2);
    const diag = screenToWorldDir({ x: 1, y: 1 });
    expect(Math.hypot(diag.x, diag.y)).toBeLessThanOrEqual(1.001);
    expect(screenToWorldDir({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe("textes et limites publiées", () => {
  it("nom : longueurs de LIMITS, caractères de contrôle retirés", () => {
    expect(validateName(" a ")).not.toBeNull();
    expect(validateName("Alix")).toBeNull();
    expect(validateName("x".repeat(LIMITS.nameMax))).toBeNull();
    expect(validateName("x".repeat(LIMITS.nameMax + 1))).not.toBeNull();
    expect(cleanText(" A\u0000l\u001fix\u007f ")).toBe("Alix");
  });
  it("chat : vide ou trop long refusé", () => {
    expect(cleanChat("  ")).toBeNull();
    expect(cleanChat("x".repeat(LIMITS.chatMax))).not.toBeNull();
    expect(cleanChat("x".repeat(LIMITS.chatMax + 1))).toBeNull();
    expect(cleanChat(" salut\n ")).toBe("salut");
  });
  it("seau à jetons", () => {
    const b = new TokenBucket(1, 2);
    expect([b.take(0), b.take(0), b.take(0)]).toEqual([true, true, false]);
    expect(b.waitMs(0)).toBe(1000);
    expect(b.take(1000)).toBe(true);
  });
});

describe("horloge serveur (recharges)", () => {
  it("pong : temps serveur + demi aller-retour, lissé", () => {
    const c = new WallClock();
    c.onSnapshot(9_000, 100); // ignoré dès qu'un pong arrive
    expect(c.serverNow(100)).toBe(9_000);
    c.onPong(1000, 50_000, 1100);
    expect(c.serverNow(1100)).toBe(50_050);
    c.onSnapshot(99_999, 1200);
    expect(c.serverNow(1200)).toBe(50_150);
  });
});

describe("carte de zone", () => {
  it("conversion carte ↔ monde, bornée à la zone", () => {
    const zone = { width: 40, height: 20 };
    const scale = fitScale(zone, { width: 200, height: 200 });
    expect(scale).toBe(5);
    expect(mapToWorld(100, 50, zone, scale)).toEqual({ x: 20, y: 10 });
    expect(mapToWorld(-10, 999, zone, scale)).toEqual({ x: 0, y: 20 });
    expect(worldToMap({ x: 2, y: 3 }, scale)).toEqual({ x: 10, y: 15 });
  });
});

describe("focus", () => {
  it("rien à annuler tant que rien n'a été envoyé ; reset oublie l'état serveur", () => {
    const f = new FocusController();
    expect(f.poll(0)).toBeNull();
    f.hovered = "m1";
    const msg = f.poll(0)!;
    f.markSent(msg, 0);
    f.reset();
    f.selected = "m1";
    expect(f.poll(1)).toEqual({ t: "focus", target: "m1" });
  });
});

describe("codes de fermeture", () => {
  it("textes", () => {
    expect(closeText(4003)).toBe("connecté ailleurs");
    expect(closeText(1006)).toBe("connexion perdue");
  });
});
