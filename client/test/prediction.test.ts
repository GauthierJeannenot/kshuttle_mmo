import { describe, expect, it } from "vitest";
import { Predictor } from "../src/game/prediction";
import { stepMovement } from "../src/game/movement";
import { TICK_MS } from "../src/config";
import { openZone } from "./helpers";

const zone = openZone(30, 30);
const dt = TICK_MS / 1000;
const right = { x: 1, y: 0 };

describe("prédiction locale", () => {
  it("applique chaque intention immédiatement avec un seq croissant", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    const m1 = p.applyInput(zone, right);
    const m2 = p.applyInput(zone, right);
    expect(m1).toMatchObject({ t: "move", seq: 1 });
    expect(m2).toMatchObject({ t: "move", seq: 2 });
    expect(p.pos!.x).toBeCloseTo(5 + 2 * 4 * dt);
    expect(p.pending).toHaveLength(2);
  });

  it("réconciliation sans écart : la position ne bouge pas", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    for (let i = 0; i < 5; i++) p.applyInput(zone, right);
    // Le serveur a traité les 3 premières intentions.
    let server = { x: 5, y: 5 };
    for (let i = 0; i < 3; i++) server = stepMovement(zone, server, right, dt);
    const before = { ...p.pos! };
    p.reconcile(zone, server, 3);
    expect(p.pending.map((i) => i.seq)).toEqual([4, 5]);
    expect(p.pos!.x).toBeCloseTo(before.x);
    expect(p.pos!.y).toBeCloseTo(before.y);
    expect(Math.hypot(p.visualOffset.x, p.visualOffset.y)).toBeCloseTo(0);
  });

  it("réconciliation avec correction : repart du serveur et rejoue le reste", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    for (let i = 0; i < 4; i++) p.applyInput(zone, right);
    // Le serveur nous a bloqués : position inchangée après 2 intentions.
    p.reconcile(zone, { x: 5, y: 5 }, 2);
    expect(p.pos!.x).toBeCloseTo(5 + 2 * 4 * dt);
    // L'écart visuel conserve l'ancienne position affichée, puis se résorbe.
    expect(p.renderPos!.x).toBeCloseTo(5 + 4 * 4 * dt);
    p.decayOffset(1);
    expect(p.renderPos!.x).toBeCloseTo(p.pos!.x, 3);
  });

  it("grand écart : téléportation sans lissage", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    p.applyInput(zone, right);
    p.reconcile(zone, { x: 20, y: 20 }, 1);
    expect(p.pos).toEqual({ x: 20, y: 20 });
    expect(p.visualOffset).toEqual({ x: 0, y: 0 });
  });

  it("ignore un ackSeq ancien (instantané en retard)", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    for (let i = 0; i < 3; i++) p.applyInput(zone, right);
    p.reconcile(zone, { x: 5, y: 5 }, 0);
    expect(p.pending).toHaveLength(3);
  });

  it("les seq continuent de croître après un reset", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    p.applyInput(zone, right);
    p.reset({ x: 5, y: 5 });
    expect(p.applyInput(zone, right)).toMatchObject({ seq: 2 });
  });
});
