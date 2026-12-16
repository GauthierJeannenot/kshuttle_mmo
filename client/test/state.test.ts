import { describe, expect, it, vi } from "vitest";
import { GameState, FLOATER_LIFETIME_MS, NOTICE_LIFETIME_MS, errorText } from "../src/game/state";
import { parseServerMessage } from "../src/net/messages";
import { entity, item, monster, openZone, selfState, snapshot, welcome } from "./helpers";

function ready() {
  const onToken = vi.fn();
  const onError = vi.fn();
  const s = new GameState({ onToken, onError });
  s.handle(welcome(), 0);
  return { s, onToken, onError };
}

describe("welcome et instantanés", () => {
  it("welcome : zone, identité, jeton, compétences, état propre et inventaire", () => {
    const { s, onToken } = ready();
    expect(s.you).toBe("me");
    expect(s.zone?.id).toBe("test");
    expect(onToken).toHaveBeenCalledWith("tok");
    expect(s.skills).toHaveLength(6);
    expect(s.me?.level).toBe(1);
    expect(s.auto.config.skillOrder).toEqual(["strike", "bash"]);
    expect(s.canMove()).toBe(false); // position inconnue avant le premier instantané
  });

  it("premier instantané : initialise la prédiction et l'horloge serveur", () => {
    const { s } = ready();
    s.handle(snapshot(1, [entity("me", 3, 4), monster("m1", 8, 8)], 0, 5000), 100);
    expect(s.predictor.pos).toEqual({ x: 3, y: 4 });
    expect(s.canMove()).toBe(true);
    expect(s.latest.size).toBe(2);
    expect(s.wallClock.serverNow(100)).toBe(5000);
  });

  it("ignore un instantané en retard", () => {
    const { s } = ready();
    s.handle(snapshot(5, [entity("me", 3, 4)]), 0);
    s.handle(snapshot(4, [entity("me", 9, 9)]), 0);
    expect(s.latest.get("me")!.pos).toEqual({ x: 3, y: 4 });
  });

  it("types de monstres : ceux de la zone (contrat 2.1), même s'ils n'ont pas encore été vus", () => {
    const { s } = ready();
    expect([...s.monsterTypes.keys()]).toEqual(["imp"]);
    expect(s.monsterTypes.get("imp")).toEqual(openZone().monsterTypes[0]);
    s.handle(snapshot(1, [monster("c", 7, 7, "wolf")]), 0);
    expect([...s.monsterTypes.keys()]).toEqual(["imp"]);
    s.handle({ t: "zone_change", zone: { ...openZone(10, 10), id: "autre", monsterTypes: [] } }, 0);
    expect(s.monsterTypes.size).toBe(0);
  });

  it("welcome : taille de l'inventaire", () => {
    const { s } = ready();
    expect(s.inventorySize).toBe(100);
  });

  it("monstre qui rentre (evading) et cible de l'auto-combat", () => {
    const { s } = ready();
    s.handle(snapshot(1, [monster("a", 5, 5, "imp", { evading: true }), monster("b", 6, 6)]), 0);
    expect(s.isEvading("a")).toBe(true);
    expect(s.isEvading("b")).toBe(false);
    expect(s.autoTarget).toBeNull();
    s.handle({ t: "self", self: selfState({ autoCombat: { ...selfState().autoCombat, enabled: true, target: "b" } }) }, 0);
    expect(s.autoTarget).toBe("b");
  });

  it("butin perdu (inventaire plein) : notification", () => {
    const { s } = ready();
    s.handle({ t: "loot", items: [], from: "m1", lost: [item("x", { name: "Capuche" })] }, 0);
    expect(s.notices.map((n) => n.text)).toEqual(["Inventaire plein, perdu : Capuche"]);
  });

  it("monstre attribué à un autre joueur", () => {
    const { s } = ready();
    expect(s.isTaggedByOther(monster("a", 1, 1, "imp", { taggedBy: "other" }))).toBe(true);
    expect(s.isTaggedByOther(monster("a", 1, 1, "imp", { taggedBy: "me" }))).toBe(false);
    expect(s.isTaggedByOther(monster("a", 1, 1, "imp", { taggedBy: null }))).toBe(false);
    expect(s.isTaggedByOther(entity("p", 1, 1, { taggedBy: "other" }))).toBe(false);
  });

  it("zone_change : nouvelle zone, état remis à zéro", () => {
    const { s } = ready();
    s.handle(snapshot(1, [entity("me", 3, 3)]), 0);
    s.moveTarget = { x: 5, y: 5 };
    s.handle({ t: "zone_change", zone: { ...openZone(10, 10), id: "autre", name: "Autre" } }, 0);
    expect(s.zone?.id).toBe("autre");
    expect(s.latest.size).toBe(0);
    expect(s.predictor.pos).toBeNull();
    expect(s.moveTarget).toBeNull();
  });
});

describe("affichage du joueur", () => {
  it("prédit pendant le déplacement manuel, interpolé quand le serveur le déplace", () => {
    const { s } = ready();
    s.handle(snapshot(2, [entity("me", 3, 3)]), 1000);
    s.handle(snapshot(4, [entity("me", 4, 3)]), 1100);
    s.handle(snapshot(6, [entity("me", 5, 3)]), 1200);
    // Aucune intention : c'est le serveur qui déplace (auto-combat) → position interpolée dans le passé.
    const a = s.renderEntities(1300).find((e) => e.id === "me")!;
    expect(s.selfDisplayMode).toBe("server");
    expect(a.pos.x).toBeCloseTo(4, 1);
    // Une touche : on passe à la position prédite, sans saut (écart lissé).
    s.predictor.applyInput(s.zone!, { x: 1, y: 0 });
    const b = s.renderEntities(1301).find((e) => e.id === "me")!;
    expect(s.selfDisplayMode).toBe("predicted");
    expect(Math.abs(b.pos.x - a.pos.x)).toBeLessThan(0.05);
    // Puis l'écart se résorbe vers la position prédite.
    const c = s.renderEntities(2500).find((e) => e.id === "me")!;
    expect(c.pos.x).toBeCloseTo(s.predictor.pos!.x, 2);
  });

  it("les autres entités sont interpolées", () => {
    const { s } = ready();
    s.handle(snapshot(2, [entity("me", 3, 3), entity("o", 0, 0)]), 1000);
    s.handle(snapshot(4, [entity("me", 3, 3), entity("o", 2, 0)]), 1100);
    const view = new Map(s.renderEntities(1250).map((e) => [e.id, e]));
    expect(view.get("o")!.pos.x).toBeCloseTo(1);
  });
});

describe("nouveaux messages du contrat v2", () => {
  it("self : met à jour l'état propre et confirme l'auto-combat", () => {
    const { s } = ready();
    s.auto.requestEnabled(true, 0);
    expect(s.auto.enabled).toBe(true);
    s.handle({ t: "self", self: selfState({ level: 2, autoCombat: { enabled: true, config: selfState().autoCombat.config, target: null } }) }, 10);
    expect(s.me?.level).toBe(2);
    expect(s.auto.hasPending).toBe(false);
    expect(s.auto.enabled).toBe(true);
  });

  it("inventory : remplace l'inventaire et marque les nouveautés", () => {
    const { s } = ready();
    s.handle({ t: "inventory", items: [item("a"), item("b", { quantity: 2 })] }, 0);
    expect(s.inventory).toHaveLength(2);
    expect([...s.newItems].sort()).toEqual(["a", "b"]);
    s.newItems.clear();
    s.handle({ t: "inventory", items: [item("b", { quantity: 3 })] }, 0);
    expect([...s.newItems]).toEqual(["b"]);
  });

  it("loot : notification avec les objets", () => {
    const { s } = ready();
    s.handle({ t: "loot", from: "m1", items: [item("Croc", { quantity: 2, rarity: "rare" }), item("Hache", { kind: "equipment" })] }, 100);
    expect(s.notices).toHaveLength(1);
    expect(s.notices[0]).toMatchObject({ kind: "loot", text: "Butin : Croc ×2, Hache" });
    expect(s.notices[0]!.items).toHaveLength(2);
    s.prune(100 + NOTICE_LIFETIME_MS.loot + 1);
    expect(s.notices).toHaveLength(0);
  });

  it("rejected : texte sobre, annule la demande d'auto-combat ou la destination", () => {
    const { s } = ready();
    s.auto.requestEnabled(true, 0);
    s.handle({ t: "rejected", action: "auto_toggle", reason: "dead" }, 0);
    expect(s.auto.enabled).toBe(false);
    s.moveTarget = { x: 3, y: 3 };
    s.handle({ t: "rejected", action: "move_to", reason: "unreachable" }, 0);
    expect(s.moveTarget).toBeNull();
    s.handle({ t: "rejected", action: "use_skill", reason: "out_of_range" }, 0);
    expect(s.notices.map((n) => n.text)).toEqual(["Impossible : vous êtes K.O.", "Destination inaccessible", "Hors de portée"]);
  });

  it("chat : canal conservé", () => {
    const { s } = ready();
    s.handle({ t: "chat", channel: "global", from: "Alix", text: "salut" }, 0);
    expect(s.chat.at(-1)).toEqual({ channel: "global", from: "Alix", text: "salut" });
  });

  it("événements : dégâts, soins, mort, réapparition, montée de niveau", () => {
    const { s } = ready();
    s.handle(snapshot(1, [entity("me", 3, 3), monster("m1", 8, 8)]), 0);
    s.handle({ t: "event", kind: "damage", target: "m1", source: "me", amount: 12 }, 100);
    s.handle({ t: "event", kind: "damage", target: "me", source: "m1", amount: 3 }, 100);
    s.handle({ t: "event", kind: "heal", target: "me", source: "me", amount: 7 }, 100);
    expect(s.floaters.map((f) => [f.kind, f.text])).toEqual([
      ["damage", "-12"],
      ["damage_taken", "-3"],
      ["heal", "+7"],
    ]);
    s.prune(100 + FLOATER_LIFETIME_MS + 1);
    expect(s.floaters).toHaveLength(0);

    s.target = "m1";
    s.handle({ t: "event", kind: "death", target: "m1", source: "me" }, 0);
    expect(s.isDead("m1")).toBe(true);
    expect(s.target).toBeNull();
    s.handle({ t: "event", kind: "respawn", target: "m1" }, 0);
    expect(s.isDead("m1")).toBe(false);

    s.handle({ t: "event", kind: "level_up", target: "me", level: 2 }, 0);
    expect(s.notices.at(-1)).toMatchObject({ kind: "level_up", text: "Niveau 2 atteint !" });
    expect(s.chat.at(-1)?.text).toContain("niveau 2");
  });

  it("événements 2.7 : critique, raté, esquive parfaite, incantation", () => {
    const { s } = ready();
    s.handle(snapshot(1, [entity("me", 3, 3), monster("m1", 4, 3)]), 0);
    s.handle({ t: "event", kind: "damage", target: "m1", source: "me", amount: 40, crit: true }, 0);
    s.handle({ t: "event", kind: "miss", target: "m1", source: "me", skill: "strike" }, 0);
    s.handle({ t: "event", kind: "miss", target: "me", source: "m1", perfect: true }, 0);
    s.handle({ t: "event", kind: "cast", source: "me", target: "m1", skill: "bash", until: 5000 }, 0);
    expect(s.floaters.map((f) => [f.kind, f.text])).toEqual([
      ["crit", "-40 !"],
      ["miss", "Raté"],
      ["miss", "Esquive !"],
      ["skill", "Coup de bouclier…"],
    ]);
    // Le décodeur accepte un `cast` sans cible et refuse un `self` sans attributs.
    expect(parseServerMessage(JSON.stringify({ t: "event", kind: "cast", source: "me", target: null, skill: "oak", until: 1 }))).not.toBeNull();
    const { attributes: _a, ...noAttributes } = selfState();
    expect(parseServerMessage(JSON.stringify({ t: "self", self: noAttributes }))).toBeNull();
  });

  it("événement skill : nom affiché pour les compétences longues seulement", () => {
    const { s } = ready();
    s.handle(snapshot(1, [entity("me", 3, 3), monster("m1", 4, 3)]), 0);
    s.handle({ t: "event", kind: "skill", source: "me", target: "m1", skill: "strike" }, 0);
    s.handle({ t: "event", kind: "skill", source: "me", target: "m1", skill: "bash" }, 0);
    expect(s.floaters.map((f) => f.text)).toEqual(["Coup de bouclier"]);
  });

  it("ma mort bloque le déplacement ; ma réapparition repart de la position serveur", () => {
    const { s } = ready();
    s.handle(snapshot(1, [entity("me", 3, 3)]), 0);
    s.handle({ t: "event", kind: "death", target: "me" }, 0);
    expect(s.canMove()).toBe(false);
    s.handle({ t: "event", kind: "respawn", target: "me" }, 0);
    s.handle(snapshot(2, [entity("me", 10, 10)]), 0);
    expect(s.predictor.pos).toEqual({ x: 10, y: 10 });
    expect(s.canMove()).toBe(true);
  });

  it("une entité morte reste dans l'instantané avec hp = 0", () => {
    const { s } = ready();
    s.handle(snapshot(1, [entity("me", 3, 3), monster("m1", 8, 8, "imp", { hp: 0 })]), 0);
    expect(s.isDead("m1")).toBe(true);
    s.handle(snapshot(2, [entity("me", 3, 3), monster("m1", 8, 8, "imp", { hp: 50 })]), 0);
    expect(s.isDead("m1")).toBe(false);
  });

  it("destination atteinte : le marqueur disparaît", () => {
    const { s } = ready();
    s.moveTarget = { x: 5, y: 5 };
    s.handle(snapshot(1, [entity("me", 3, 3)]), 0);
    expect(s.moveTarget).not.toBeNull();
    s.handle(snapshot(2, [entity("me", 4.8, 5.1)]), 0);
    expect(s.moveTarget).toBeNull();
  });

  it("pong : latence et horloge serveur", () => {
    const { s } = ready();
    s.handle({ t: "pong", clientTime: 1000, serverTime: 50_000 }, 1080);
    expect(s.latency.lastRtt).toBe(80);
    expect(s.wallClock.serverNow(1080)).toBe(50_040);
  });

  it("error : ligne système et rappel, avec délai conseillé", () => {
    const { s, onError } = ready();
    const e = { t: "error", code: "rate_limited", message: "doucement", retryAfterMs: 2500 } as const;
    s.handle(e, 0);
    expect(onError).toHaveBeenCalledWith(e);
    expect(s.chat.at(-1)).toMatchObject({ channel: "system", text: "Trop de messages envoyés (réessayer dans 3 s)." });
    expect(errorText({ t: "error", code: "server_full", message: "" })).toBe("Serveur plein.");
  });

  it("limite l'historique du chat", () => {
    const { s } = ready();
    for (let i = 0; i < 150; i++) s.handle({ t: "chat", channel: "zone", from: "x", text: String(i) }, 0);
    expect(s.chat).toHaveLength(100);
    expect(s.chat[0]!.text).toBe("50");
  });
});

describe("décodage des trames", () => {
  it("accepte les messages valides du contrat v2", () => {
    expect(parseServerMessage(JSON.stringify({ t: "pong", clientTime: 1, serverTime: 2 }))).toMatchObject({ t: "pong" });
    expect(parseServerMessage(JSON.stringify(welcome()))).toMatchObject({ t: "welcome" });
    expect(parseServerMessage(JSON.stringify({ t: "self", self: selfState() }))).toMatchObject({ t: "self" });
    expect(parseServerMessage(JSON.stringify({ t: "inventory", items: [item("a")] }))).toMatchObject({ t: "inventory" });
    expect(parseServerMessage(JSON.stringify({ t: "loot", items: [], from: "m" }))).toMatchObject({ t: "loot" });
    expect(parseServerMessage(JSON.stringify({ t: "rejected", action: "move_to", reason: "unreachable" }))).toMatchObject({ t: "rejected" });
    expect(parseServerMessage(JSON.stringify({ t: "event", kind: "skill", source: "a", target: null, skill: "s" }))).toMatchObject({ kind: "skill" });
  });
  it("rejette JSON invalide, type inconnu ou champs manquants", () => {
    expect(parseServerMessage("{pas du json")).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: "inconnu" }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: "snapshot", tick: 1, ackSeq: 0, entities: [] }))).toBeNull(); // sans serverTime
    expect(parseServerMessage(JSON.stringify({ t: "chat", from: "a", text: "b" }))).toBeNull(); // sans canal
    expect(parseServerMessage(JSON.stringify({ t: "self", self: { level: 1 } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify([1, 2]))).toBeNull();
  });
});

describe("itémisation (contrat 2.9)", () => {
  it("forge, raffinage, affixes, recyclage : notifications ; annonces dans le chat", () => {
    const { s } = ready();
    const blade = item("w1", { name: "Lame", kind: "equipment" });
    s.handle(parseServerMessage(JSON.stringify({ t: "craft_result", recipe: "ash_blade", success: true, chance: 71, item: blade }))!, 0);
    s.handle(parseServerMessage(JSON.stringify({ t: "craft_result", recipe: "ash_blade", success: false, chance: 12 }))!, 0);
    s.handle(parseServerMessage(JSON.stringify({ t: "refine_result", item: "w1", name: "Lame", success: false, refine: 7, destroyed: true }))!, 0);
    s.handle(parseServerMessage(JSON.stringify({ t: "salvage_result", currency: 42 }))!, 0);
    s.handle(parseServerMessage(JSON.stringify({ t: "announce", kind: "refine_success", player: "Sigrid", item: "Lame", refine: 10 }))!, 0);
    expect(s.notices.map((n) => n.text)).toEqual([
      "Forgé (71 %) : Lame",
      "Échec de la forge (12 %) : ash_blade, composants perdus",
      "Raffinage raté : Lame est détruit",
      "Recyclage : +42 ◉",
    ]);
    expect(s.chat.at(-1)?.text).toBe("Sigrid a raffiné Lame à +10 !");
    expect(parseServerMessage(JSON.stringify({ t: "salvage_result" }))).toBeNull();
  });
});
