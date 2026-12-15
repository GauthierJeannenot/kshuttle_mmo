import { describe, expect, it, vi } from "vitest";
import type { ServerMessage } from "../../shared/protocol";
import { PROTOCOL_VERSION } from "../../shared/protocol";
import { GameState, FLOATER_LIFETIME_MS } from "../src/game/state";
import { parseServerMessage } from "../src/net/messages";
import { entity, openZone } from "./helpers";

const zone = openZone(20, 20);
const welcome: ServerMessage = { t: "welcome", protocol: PROTOCOL_VERSION, you: "me", token: "tok", zone };

function ready() {
  const onToken = vi.fn();
  const onError = vi.fn();
  const s = new GameState({ onToken, onError });
  s.handle(welcome, 0);
  return { s, onToken, onError };
}

describe("traitement des messages", () => {
  it("welcome : zone, identité et jeton", () => {
    const { s, onToken } = ready();
    expect(s.you).toBe("me");
    expect(s.zone?.id).toBe("test");
    expect(onToken).toHaveBeenCalledWith("tok");
    expect(s.canMove()).toBe(false); // position inconnue avant le premier instantané
  });

  it("premier instantané : initialise la prédiction", () => {
    const { s } = ready();
    s.handle({ t: "snapshot", tick: 1, ackSeq: 0, entities: [entity("me", 3, 4), entity("m1", 8, 8, { kind: "monster" })] }, 0);
    expect(s.predictor.pos).toEqual({ x: 3, y: 4 });
    expect(s.canMove()).toBe(true);
    expect(s.latest.size).toBe(2);
  });

  it("ignore un instantané en retard", () => {
    const { s } = ready();
    s.handle({ t: "snapshot", tick: 5, ackSeq: 0, entities: [entity("me", 3, 4)] }, 0);
    s.handle({ t: "snapshot", tick: 4, ackSeq: 0, entities: [entity("me", 9, 9)] }, 0);
    expect(s.latest.get("me")!.pos).toEqual({ x: 3, y: 4 });
  });

  it("le joueur est rendu à sa position prédite, les autres interpolés", () => {
    const { s } = ready();
    s.handle({ t: "snapshot", tick: 2, ackSeq: 0, entities: [entity("me", 3, 3), entity("o", 0, 0)] }, 1000);
    s.handle({ t: "snapshot", tick: 4, ackSeq: 0, entities: [entity("me", 3, 3), entity("o", 2, 0)] }, 1100);
    s.predictor.applyInput(zone, { x: 1, y: 0 });
    // 200 ms de retard d'interpolation : à 1250 ms locales on vise le temps serveur du tick 3.
    const view = new Map(s.renderEntities(1250).map((e) => [e.id, e]));
    expect(view.get("o")!.pos.x).toBeCloseTo(1);
    expect(view.get("me")!.pos.x).toBeGreaterThan(3);
  });

  it("event damage : texte flottant à la position de la cible, qui expire", () => {
    const { s } = ready();
    s.handle({ t: "snapshot", tick: 1, ackSeq: 0, entities: [entity("m1", 8, 8, { kind: "monster" })] }, 0);
    s.handle({ t: "event", kind: "damage", target: "m1", amount: 12, source: "me" }, 100);
    expect(s.floaters).toHaveLength(1);
    expect(s.floaters[0]).toMatchObject({ kind: "damage", text: "-12", pos: { x: 8, y: 8 } });
    s.pruneFloaters(100 + FLOATER_LIFETIME_MS + 1);
    expect(s.floaters).toHaveLength(0);
  });

  it("event death puis respawn", () => {
    const { s } = ready();
    s.handle({ t: "snapshot", tick: 1, ackSeq: 0, entities: [entity("m1", 8, 8, { kind: "monster" })] }, 0);
    s.target = "m1";
    s.handle({ t: "event", kind: "death", target: "m1" }, 0);
    expect(s.isDead("m1")).toBe(true);
    expect(s.target).toBeNull();
    s.handle({ t: "event", kind: "respawn", target: "m1" }, 0);
    expect(s.isDead("m1")).toBe(false);
  });

  it("ma mort bloque le déplacement ; ma réapparition repart de la position serveur", () => {
    const { s } = ready();
    s.handle({ t: "snapshot", tick: 1, ackSeq: 0, entities: [entity("me", 3, 3)] }, 0);
    s.handle({ t: "event", kind: "death", target: "me" }, 0);
    expect(s.canMove()).toBe(false);
    s.handle({ t: "event", kind: "respawn", target: "me" }, 0);
    s.handle({ t: "snapshot", tick: 2, ackSeq: 0, entities: [entity("me", 10, 10)] }, 0);
    expect(s.predictor.pos).toEqual({ x: 10, y: 10 });
    expect(s.canMove()).toBe(true);
  });

  it("zone_change : nouvelle zone, état remis à zéro", () => {
    const { s } = ready();
    s.handle({ t: "snapshot", tick: 1, ackSeq: 0, entities: [entity("me", 3, 3)] }, 0);
    s.handle({ t: "zone_change", zone: { ...openZone(10, 10), id: "autre" } }, 0);
    expect(s.zone?.id).toBe("autre");
    expect(s.latest.size).toBe(0);
    expect(s.predictor.pos).toBeNull();
  });

  it("chat, pong et error", () => {
    const { s, onError } = ready();
    s.handle({ t: "chat", from: "Alix", text: "salut" }, 0);
    expect(s.chat.at(-1)).toEqual({ from: "Alix", text: "salut" });
    s.handle({ t: "pong", clientTime: 1000, serverTime: 0 }, 1080);
    expect(s.latency.lastRtt).toBe(80);
    s.handle({ t: "error", code: "rate_limited", message: "doucement" }, 0);
    expect(onError).toHaveBeenCalledWith("rate_limited", "doucement");
    expect(s.chat.at(-1)?.system).toBe(true);
  });

  it("limite l'historique du chat", () => {
    const { s } = ready();
    for (let i = 0; i < 150; i++) s.handle({ t: "chat", from: "x", text: String(i) }, 0);
    expect(s.chat).toHaveLength(100);
    expect(s.chat[0]!.text).toBe("50");
  });
});

describe("décodage des trames", () => {
  it("accepte un message valide", () => {
    expect(parseServerMessage(JSON.stringify({ t: "pong", clientTime: 1, serverTime: 2 }))).toMatchObject({ t: "pong" });
  });
  it("rejette JSON invalide, type inconnu ou champs manquants", () => {
    expect(parseServerMessage("{pas du json")).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: "inconnu" }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: "snapshot", tick: 1 }))).toBeNull();
    expect(parseServerMessage(JSON.stringify([1, 2]))).toBeNull();
  });
});
