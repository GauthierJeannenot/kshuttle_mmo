import { describe, expect, it } from "vitest";
import { affordableSteps, raiseCost } from "../src/game/attributes";
import { derivedRows } from "../src/ui/character";
import { selfState } from "./helpers";

describe("attributs façon Ragnarok", () => {
  it("coût croissant : 2 points jusqu'à 10, puis +1 tous les 10", () => {
    expect(raiseCost(1, 1)).toBe(2);
    expect(raiseCost(1, 9)).toBe(18);
    expect(raiseCost(10, 2)).toBe(5);
    expect(raiseCost(98, 1)).toBe(11);
    expect(raiseCost(99, 1)).toBe(Infinity);
  });

  it("crans abordables : limités par les points et le maximum", () => {
    expect(affordableSteps(1, 48, 10)).toBe(10);
    expect(affordableSteps(10, 4, 10)).toBe(1);
    expect(affordableSteps(98, 500, 10)).toBe(1);
    expect(affordableSteps(99, 500, 10)).toBe(0);
  });

  it("panneau : stats dérivées affichées comme la fenêtre de statut", () => {
    const rows = Object.fromEntries(derivedRows(selfState()).map(([label, value]) => [label, value]));
    expect(rows.ATK).toBe("10 + 15");
    expect(rows.Critique).toBe("1,3 %");
    expect(rows.ASPD).toBe("150 (1,00 s)");
  });
});
