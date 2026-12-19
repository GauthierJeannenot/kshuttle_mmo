import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { statusAtk, steppedSquare } from "../src/combat/stats.ts";
import { healAmount } from "../src/combat/damage.ts";

const attrs = (o: Partial<Record<"str" | "agi" | "vit" | "int" | "dex" | "luk", number>>) => ({ str: 1, agi: 1, vit: 1, int: 1, dex: 1, luk: 1, ...o });

describe("paliers de stats lissés", () => {
  it("steppedSquare rejoint floor(x / n)² à chaque palier et monte entre deux", () => {
    for (const n of [5, 7, 10, 20]) {
      for (let k = 0; k <= 10; k++) assert.equal(steppedSquare(k * n, n), k * k);
      for (let x = 1; x <= 130; x++) {
        assert.ok(steppedSquare(x, n) > steppedSquare(x - 1, n));
        assert.ok(steppedSquare(x, n) >= Math.floor(x / n) ** 2);
      }
    }
  });

  it("ATK de statut : plus de saut à 90 de FOR, même valeur au palier", () => {
    const atk = (str: number) => statusAtk(attrs({ str }), false);
    assert.equal(atk(90), 90 + 81);
    // Ragnarok : FOR 89 → 90 donnait +18 d'un coup ; lissé, chaque point rapporte environ 1 + 1,7.
    for (let s = 2; s <= 99; s++) assert.ok(atk(s) - atk(s - 1) <= 3, `FOR ${s}`);
  });

  it("soin : (niveau + INT) / 8 n'est plus arrondi avant le facteur", () => {
    assert.equal(healAmount(1, 15, 12), 24); // 16 / 8 × 12
    assert.equal(healAmount(1, 19, 12), 30); // 20 / 8 × 12 (Ragnarok : 24)
  });
});
