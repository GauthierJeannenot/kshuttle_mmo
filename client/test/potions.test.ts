import { describe, expect, it } from "vitest";
import type { ClientMessage, ShopOffer } from "../../shared/protocol";
import { LIMITS } from "../../shared/protocol";
import { bestPotion, checkBuy, maxAffordable, potionSlot } from "../src/game/potions";
import { GameSession } from "../src/game/session";
import { validateClientMessage } from "../dev/mock/validate";
import { entity, item, selfState, snapshot, welcome } from "./helpers";

const SHOP: ShopOffer[] = [
  { item: "sip", name: "Gorgée", description: "Rend 100 PV.", price: 10, minLevel: 1 },
  { item: "horn", name: "Corne", description: "Rend 250 PV.", price: 40, minLevel: 10 },
];

const sip = (q = 3) => item("u-sip", { def: "sip", name: "Gorgée", kind: "consumable", quantity: q });
const horn = (q = 2) => item("u-horn", { def: "horn", name: "Corne", kind: "consumable", quantity: q });

describe("choix de la potion", () => {
  it("la plus forte utilisable à ce niveau, jamais un matériau", () => {
    const inv = [item("moss"), sip(), horn()];
    expect(bestPotion(inv, SHOP, 5)?.def).toBe("sip");
    expect(bestPotion(inv, SHOP, 12)?.def).toBe("horn");
    expect(bestPotion([item("moss")], SHOP, 12)).toBeNull();
  });

  it("bouton de potion : quantité et recharge restante", () => {
    const slot = potionSlot([sip(4)], SHOP, 1, 5_000, 2_000);
    expect(slot).toMatchObject({ count: 4, cooldownMs: 3_000 });
    expect(potionSlot([sip(4)], SHOP, 1, 0, null).cooldownMs).toBe(0);
  });

  it("case de potion : attend aussi la fin du soin de potion en cours (contrat 2.15)", () => {
    const hots = [{ item: "sip", source: "p1", until: 40_000 }, { skill: "heal", source: "p2", until: 90_000 }];
    expect(potionSlot([sip(4)], SHOP, 1, 5_000, 2_000, hots).cooldownMs).toBe(38_000);
  });

  it("achat : vérification locale et quantité maximale", () => {
    expect(checkBuy(SHOP[0], 3, 30, LIMITS.buyMax)).toBe("ok");
    expect(checkBuy(SHOP[0], 4, 30, LIMITS.buyMax)).toBe("currency");
    expect(checkBuy(SHOP[0], 0, 30, LIMITS.buyMax)).toBe("invalid");
    expect(checkBuy(undefined, 1, 30, LIMITS.buyMax)).toBe("invalid");
    expect(maxAffordable(SHOP[0]!, 1_000_000, LIMITS.buyMax)).toBe(LIMITS.buyMax);
    expect(maxAffordable(SHOP[1]!, 79, LIMITS.buyMax)).toBe(1);
  });
});

class FakeSender {
  isOpen = true;
  sent: ClientMessage[] = [];
  send(msg: ClientMessage) {
    this.sent.push(msg);
    return true;
  }
}

function ready(selfExtra: Parameters<typeof selfState>[0] = {}, inventory = [sip()]) {
  const sender = new FakeSender();
  const session = new GameSession(sender);
  session.onMessage(welcome({ self: selfState(selfExtra), inventory, shop: SHOP }), 0);
  session.onMessage(snapshot(1, [entity("me", 5, 5)], 0, 1_000_050), 0);
  return { sender, session };
}

describe("session : potions et boutique", () => {
  it("H boit la meilleure potion avec un use_item valide", () => {
    const { sender, session } = ready({ level: 12 }, [sip(), horn()]);
    expect(session.drinkPotion(0)).toBe("sent");
    const msg = sender.sent.at(-1)!;
    expect(msg).toEqual({ t: "use_item", item: "u-horn" });
    expect(validateClientMessage(msg)).toBeNull();
  });

  it("sans potion ou en recharge : rien n'est envoyé", () => {
    const none = ready({}, []);
    expect(none.session.drinkPotion(0)).toBe("none");
    const cooling = ready({ itemCooldownUntil: 9_000_000 });
    expect(cooling.session.drinkPotion(0)).toBe("cooldown");
    expect(cooling.sender.sent.filter((m) => m.t === "use_item")).toHaveLength(0);
  });

  it("achat : envoyé si la bourse suffit, refusé localement sinon", () => {
    const { sender, session } = ready({ currency: 50 });
    expect(session.buy("sip", 5, 0)).toBe("sent");
    const msg = sender.sent.at(-1)!;
    expect(msg).toEqual({ t: "buy", item: "sip", quantity: 5 });
    expect(validateClientMessage(msg)).toBeNull();
    expect(session.buy("horn", 2, 0)).toBe("currency");
    expect(session.state.notices.at(-1)?.text).toBe("Pas assez de monnaie");
  });

  it("soin de potion : nom de la potion au-dessus du joueur", () => {
    const { session } = ready();
    session.onMessage({ t: "event", kind: "heal", target: "me", source: "me", amount: 100, item: "sip" }, 10);
    expect(session.state.floaters.map((f) => f.text)).toEqual(expect.arrayContaining(["+100", "Gorgée"]));
  });
});
