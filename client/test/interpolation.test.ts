import { describe, expect, it } from "vitest";
import { lerpAngle, ServerClock, SnapshotBuffer } from "../src/game/interpolation";
import { TICK_MS } from "../src/config";
import { entity } from "./helpers";

describe("interpolation", () => {
  it("interpole la position entre deux instantanés", () => {
    const b = new SnapshotBuffer();
    b.push(10, [entity("a", 0, 0)]);
    b.push(12, [entity("a", 2, 4)]);
    const s = b.sample(11 * TICK_MS);
    expect(s.get("a")!.pos).toEqual({ x: 1, y: 2 });
  });

  it("borne au premier et au dernier instantané (pas d'extrapolation)", () => {
    const b = new SnapshotBuffer();
    b.push(10, [entity("a", 0, 0)]);
    b.push(12, [entity("a", 2, 0)]);
    expect(b.sample(0).get("a")!.pos.x).toBe(0);
    expect(b.sample(99 * TICK_MS).get("a")!.pos.x).toBe(2);
  });

  it("choisit la bonne paire parmi plusieurs instantanés", () => {
    const b = new SnapshotBuffer();
    for (let t = 0; t <= 10; t += 2) b.push(t, [entity("a", t, 0)]);
    expect(b.sample(7 * TICK_MS).get("a")!.pos.x).toBeCloseTo(7);
  });

  it("entité nouvelle : affichée telle quelle ; disparue : retirée", () => {
    const b = new SnapshotBuffer();
    b.push(10, [entity("old", 0, 0)]);
    b.push(12, [entity("new", 5, 5)]);
    const s = b.sample(11 * TICK_MS);
    expect(s.has("old")).toBe(false);
    expect(s.get("new")!.pos).toEqual({ x: 5, y: 5 });
  });

  it("ignore les instantanés en retard et limite la capacité", () => {
    const b = new SnapshotBuffer(3);
    b.push(10, [entity("a", 0, 0)]);
    b.push(8, [entity("a", 9, 9)]);
    expect(b.size).toBe(1);
    for (let t = 12; t < 30; t += 2) b.push(t, []);
    expect(b.size).toBe(3);
  });

  it("interpole l'orientation par le plus court chemin", () => {
    const a = Math.PI - 0.1;
    const b = -Math.PI + 0.1;
    const mid = lerpAngle(a, b, 0.5);
    expect(Math.abs(Math.cos(mid) + 1)).toBeLessThan(1e-9);
  });
});

describe("horloge serveur", () => {
  it("garde l'écart le plus favorable", () => {
    const c = new ServerClock();
    expect(c.serverNow(0)).toBeNull();
    c.observe(1000, 5100); // arrivé avec 100 ms de retard
    c.observe(1100, 5150); // arrivé plus vite
    expect(c.serverNow(6000)).toBe(6000 - 4050);
  });

  it("se recale sur un grand saut", () => {
    const c = new ServerClock();
    c.observe(1000, 5000);
    c.observe(100000, 5100);
    expect(c.serverNow(5100)).toBe(100000);
  });
});
