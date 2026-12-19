import { describe, expect, it } from "vitest";
import { JOB_WEAPONS } from "../../shared/protocol";
import { GameState } from "../src/game/state";
import { parseServerMessage } from "../src/net/messages";
import { item, welcome } from "./helpers";

describe("contrat 2.16 : marchand personnalisé", () => {
  it("welcome et cart remplissent le chariot ; une trame mal formée est ignorée", () => {
    const s = new GameState();
    s.handle(welcome({ cart: [item("a")] }), 0);
    expect(s.cart.map((i) => i.uid)).toEqual(["a"]);
    s.handle(parseServerMessage(JSON.stringify({ t: "cart", items: [item("b"), item("c")] }))!, 0);
    expect(s.cart.map((i) => i.uid)).toEqual(["b", "c"]);
    expect(parseServerMessage(JSON.stringify({ t: "cart", items: [{ nope: 1 }] }))).toBeNull();
  });

  it("classement des forgerons reçu et gardé", () => {
    const s = new GameState();
    s.handle(welcome(), 0);
    expect(s.forgeRanking).toBeNull();
    const msg = parseServerMessage(JSON.stringify({ t: "forge_ranking", entries: [{ name: "Eitri", points: 40 }], points: 3 }));
    s.handle(msg!, 0);
    expect(s.forgeRanking).toEqual({ entries: [{ name: "Eitri", points: 40 }], points: 3 });
    expect(parseServerMessage(JSON.stringify({ t: "forge_ranking", entries: [{ name: 1 }], points: 0 }))).toBeNull();
  });

  it("marchand et évolutions : armes de Ragnarok (2.23)", () => {
    for (const job of ["merchant", "smith", "alchemist"] as const) expect([...JOB_WEAPONS[job]].sort()).toEqual(["axe_1h", "axe_2h", "dagger", "mace", "sword_1h"]);
  });
});
