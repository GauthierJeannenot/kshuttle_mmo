import { describe, expect, it } from "vitest";
import { VENDING } from "../../shared/protocol";
import { GameState } from "../src/game/state";
import { defaultLine, draftEntries, maxBuyable, suggestedPrice, type DraftLine } from "../src/game/vending";
import { parseServerMessage } from "../src/net/messages";
import { item, welcome } from "./helpers";

describe("contrat 2.17 : échoppe de joueur", () => {
  it("préparation : titre, lignes cochées, bornes de quantité et de prix", () => {
    const inv = [item("a", { quantity: 5, value: 12 }), item("b", { value: 0 })];
    expect(suggestedPrice(inv[0]!)).toBe(12);
    expect(suggestedPrice(inv[1]!)).toBe(1);
    const draft = new Map<string, DraftLine>([["a", { ...defaultLine(inv[0]!), on: true, quantity: 3 }]]);
    expect(draftEntries(" Mon étal ", draft, inv)).toEqual({ ok: true, title: "Mon étal", entries: [{ item: "a", quantity: 3, price: 12 }] });
    expect(draftEntries("  ", draft, inv).ok).toBe(false);
    expect(draftEntries("x".repeat(VENDING.titleMax + 1), draft, inv).ok).toBe(false);
    expect(draftEntries("T", new Map([["a", { on: true, quantity: 6, price: 1 }]]), inv).ok).toBe(false);
    expect(draftEntries("T", new Map([["a", { on: true, quantity: 1, price: 0 }]]), inv).ok).toBe(false);
    expect(draftEntries("T", new Map([["a", { on: false, quantity: 1, price: 1 }]]), inv).ok).toBe(false);
    // Objet disparu de l'inventaire : ignoré.
    expect(draftEntries("T", new Map([["zz", { on: true, quantity: 1, price: 1 }]]), inv).ok).toBe(false);
  });

  it("quantité achetable selon la bourse", () => {
    expect(maxBuyable(10, 30, 100)).toBe(3);
    expect(maxBuyable(2, 30, 1000)).toBe(2);
    expect(maxBuyable(5, 30, 10)).toBe(0);
  });

  it("vend_shop ouvre l'échoppe vue ; vend_closed la referme ; trames mal formées ignorées", () => {
    const s = new GameState();
    s.handle(welcome(), 0);
    const shop = parseServerMessage(JSON.stringify({ t: "vend_shop", vendor: "p9", title: "Étal", entries: [{ item: item("a"), price: 5 }] }));
    s.handle(shop!, 0);
    expect(s.vendShop?.entries[0]?.price).toBe(5);
    s.handle(parseServerMessage(JSON.stringify({ t: "vend_closed", vendor: "p9", reason: "sold_out" }))!, 0);
    expect(s.vendShop).toBeNull();
    expect(s.notices.at(-1)?.text).toContain("tout vendu");
    expect(parseServerMessage(JSON.stringify({ t: "vend_shop", vendor: "p9", title: "É", entries: [{ item: item("a") }] }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: "vend_closed", vendor: "p9", reason: "nope" }))).toBeNull();
  });

  it("vend_sold : notification au vendeur", () => {
    const s = new GameState();
    s.handle(welcome(), 0);
    s.handle(parseServerMessage(JSON.stringify({ t: "vend_sold", sale: { buyer: "Ásta", name: "Défense", quantity: 2, price: 15, at: 1 } }))!, 0);
    expect(s.notices.at(-1)?.text).toBe("Échoppe : Ásta achète 2 × Défense (+30 ◉)");
  });
});
