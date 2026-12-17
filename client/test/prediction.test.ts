import { describe, expect, it } from "vitest";
import { PLAYER_SPEED, stepMovement, TICK_SECONDS } from "../../shared/simulation";
import { Predictor } from "../src/game/prediction";
import { openZone } from "./helpers";

const zone = openZone(30, 30);
const right = { x: 1, y: 0 };
const step = PLAYER_SPEED * TICK_SECONDS;

describe("prédiction locale avec la simulation partagée", () => {
  it("un move = un tick de la simulation partagée, seq croissant", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    const m1 = p.applyInput(zone, right);
    const m2 = p.applyInput(zone, right);
    expect(m1).toMatchObject({ t: "move", seq: 1 });
    expect(m2).toMatchObject({ t: "move", seq: 2 });
    expect(p.pos!.x).toBeCloseTo(5 + 2 * step);
    expect(p.pending).toHaveLength(2);
  });

  it("un serveur qui applique la même fonction ne provoque aucune correction (même le long d'un mur)", () => {
    const walled = openZone(30, 30, [[8, 4], [8, 5], [8, 6]]);
    const p = new Predictor();
    p.reset({ x: 5.5, y: 5.5 });
    const dirs = [
      ...Array(30).fill({ x: 1, y: 0.4 }),
      ...Array(10).fill({ x: 0, y: 0 }),
      ...Array(20).fill({ x: -0.6, y: -1 }),
    ];
    let server = { x: 5.5, y: 5.5 };
    const history: { x: number; y: number }[] = [];
    dirs.forEach((d, i) => {
      const msg = p.applyInput(walled, d);
      if (msg.t !== "move") throw new Error("move attendu");
      server = stepMovement(walled, server, msg.dir);
      history.push(server);
      // Un instantané tous les deux ticks, en retard d'un tick : il acquitte le seq i (position history[i - 1]).
      if (i % 2 === 1) {
        p.reconcile(walled, history[i - 1]!, i);
        expect(Math.hypot(p.visualOffset.x, p.visualOffset.y)).toBeLessThan(1e-9);
      }
    });
    p.reconcile(walled, server, dirs.length);
    expect(p.pos).toEqual(server);
    expect(Math.hypot(p.visualOffset.x, p.visualOffset.y)).toBeLessThan(1e-9);
  });

  it("réconciliation sans écart : la position ne bouge pas", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    for (let i = 0; i < 5; i++) p.applyInput(zone, right);
    let server = { x: 5, y: 5 };
    for (let i = 0; i < 3; i++) server = stepMovement(zone, server, right);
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
    p.reconcile(zone, { x: 5, y: 5 }, 2);
    expect(p.pos!.x).toBeCloseTo(5 + 2 * step);
    expect(p.renderPos!.x).toBeCloseTo(5 + 4 * step);
    p.decayOffset(1);
    expect(p.renderPos!.x).toBeCloseTo(p.pos!.x, 3);
  });

  it("déplacement par le serveur (auto-combat, move_to) : sans intention en attente, on suit le serveur", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    p.reconcile(zone, { x: 5.4, y: 5 }, 0);
    expect(p.pos).toEqual({ x: 5.4, y: 5 });
  });

  it("grand écart : téléportation sans lissage", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    p.applyInput(zone, right);
    p.reconcile(zone, { x: 20, y: 20 }, 1);
    expect(p.pos).toEqual({ x: 20, y: 20 });
    expect(p.visualOffset).toEqual({ x: 0, y: 0 });
  });

  it("ignore un ackSeq ancien et les seq continuent après un reset", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    for (let i = 0; i < 3; i++) p.applyInput(zone, right);
    p.reconcile(zone, { x: 5, y: 5 }, 0);
    expect(p.pending).toHaveLength(3);
    p.reset({ x: 5, y: 5 });
    expect(p.applyInput(zone, right)).toMatchObject({ seq: 4 });
  });
});

describe("affichage entre deux ticks", () => {
  it("la position affichée glisse du pas précédent au pas courant selon l'avancée dans le tick", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    p.applyInput(zone, right);
    p.setTickProgress(0);
    expect(p.renderPos!.x).toBeCloseTo(5);
    p.setTickProgress(0.5);
    expect(p.renderPos!.x).toBeCloseTo(5 + step / 2);
    p.setTickProgress(1);
    expect(p.renderPos!.x).toBeCloseTo(5 + step);
  });

  it("à l'arrêt, la position affichée ne bouge plus", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    p.applyInput(zone, right);
    p.applyInput(zone, { x: 0, y: 0 });
    p.setTickProgress(0.3);
    expect(p.renderPos!.x).toBeCloseTo(5 + step);
  });

  it("une réconciliation sans écart ne fait pas sauter l'affichage en cours de tick", () => {
    const p = new Predictor();
    p.reset({ x: 5, y: 5 });
    for (let i = 0; i < 3; i++) p.applyInput(zone, right);
    p.setTickProgress(0.4);
    const before = { ...p.renderPos! };
    let server = { x: 5, y: 5 };
    for (let i = 0; i < 2; i++) server = stepMovement(zone, server, right);
    p.reconcile(zone, server, 2);
    expect(p.renderPos!.x).toBeCloseTo(before.x);
    expect(p.renderPos!.y).toBeCloseTo(before.y);
  });
});
