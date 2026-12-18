import { describe, expect, it } from "vitest";
import type { ClientMessage } from "../../shared/protocol";
import { CLOSE_CODES, LIMITS, PROTOCOL_VERSION } from "../../shared/protocol";
import { FOCUS_MIN_INTERVAL_MS, TICK_MS } from "../src/config";
import { GameSession } from "../src/game/session";
import { Connection, reconnectDelay, type SocketLike } from "../src/net/connection";
import { validateClientMessage } from "../dev/mock/validate";
import { entity, monster, openZone, selfState, snapshot, welcome } from "./helpers";

class FakeSender {
  isOpen = true;
  sent: ClientMessage[] = [];
  send(msg: ClientMessage) {
    if (!this.isOpen) return false;
    this.sent.push(msg);
    return true;
  }
  last<T extends ClientMessage["t"]>(t: T): Extract<ClientMessage, { t: T }> | undefined {
    return this.sent.filter((m) => m.t === t).at(-1) as Extract<ClientMessage, { t: T }> | undefined;
  }
  count(t: ClientMessage["t"]) {
    return this.sent.filter((m) => m.t === t).length;
  }
}

const SERVER_TIME = 1_000_050;

function readySession(selfExtra: Parameters<typeof selfState>[0] = {}) {
  const sender = new FakeSender();
  const session = new GameSession(sender);
  session.onMessage(welcome({ self: selfState(selfExtra), zone: openZone(20, 20, [[10, 10]]) }), 0);
  session.onMessage(
    snapshot(1, [entity("me", 5, 5), monster("m1", 6, 5, "imp"), monster("m2", 9, 9, "wolf"), entity("ally", 4, 4)], 0, SERVER_TIME),
    0,
  );
  return { sender, session };
}

describe("boucle d'intentions de déplacement", () => {
  it("un move par tick pendant le déplacement, puis un move nul à l'arrêt, puis plus rien", () => {
    const { sender, session } = readySession();
    session.update(TICK_MS * 3, { x: 1, y: 0 }, 0);
    expect(sender.count("move")).toBe(3);
    session.update(TICK_MS * 3, { x: 0, y: 0 }, 0);
    expect(sender.count("move")).toBe(4);
    expect(sender.last("move")).toMatchObject({ seq: 4, dir: { x: 0, y: 0 } });
  });

  it("n'envoie rien hors connexion", () => {
    const { sender, session } = readySession();
    sender.isOpen = false;
    session.update(TICK_MS * 3, { x: 1, y: 0 }, 0);
    expect(session.state.predictor.pending).toHaveLength(0);
  });

  it("envoie un ping à intervalle régulier", () => {
    const { sender, session } = readySession();
    session.update(1, { x: 0, y: 0 }, 0);
    session.update(1, { x: 0, y: 0 }, 500);
    session.update(1, { x: 0, y: 0 }, 2100);
    expect(sender.count("ping")).toBe(2);
  });

  it("move_to : envoie la destination ; une touche de déplacement reprend la main", () => {
    const { sender, session } = readySession();
    expect(session.moveTo({ x: 15.5, y: 12.5 })).toBe(true);
    expect(sender.last("move_to")).toEqual({ t: "move_to", pos: { x: 15.5, y: 12.5 } });
    expect(session.state.moveTarget).toEqual({ x: 15.5, y: 12.5 });
    session.update(TICK_MS, { x: 0, y: 1 }, 100);
    expect(session.state.moveTarget).toBeNull();
    expect(sender.last("move")?.dir).toEqual({ x: 0, y: 1 });
  });

  it("move_to : refusé localement sur un obstacle, borné à la zone", () => {
    const { sender, session } = readySession();
    expect(session.moveTo({ x: 10.5, y: 10.5 })).toBe(false);
    expect(session.state.notices.at(-1)?.text).toBe("Destination inaccessible");
    session.moveTo({ x: 5, y: 99 });
    expect(sender.last("move_to")).toBeUndefined();
    expect(session.moveTo({ x: 3.5, y: 3.5 })).toBe(true);
  });
});

describe("compétences", () => {
  it("emplacements 1 à n : compétences actives apprises, l'ordre d'auto-combat d'abord", () => {
    const { session } = readySession();
    expect([1, 2, 3].map((k) => session.slotSkill(k))).toEqual(["bash", "oak", null]);
  });

  it("compétence non apprise ou passive : refusée localement", () => {
    const { sender, session } = readySession();
    expect(session.useSkill("arrow")).toBe("locked");
    expect(session.useSkill("mastery")).toBe("locked");
    expect(sender.count("use_skill")).toBe(0);
  });

  it("use_skill sur le monstre sélectionné, sinon survolé, sinon null (le serveur choisit)", () => {
    const { sender, session } = readySession();
    expect(session.useSkill("strike")).toBe("sent");
    expect(sender.last("use_skill")).toEqual({ t: "use_skill", skill: "strike", target: null });
    session.hover("m2");
    session.useSkill("bash");
    expect(sender.last("use_skill")?.target).toBe("m2");
    session.select("m1");
    session.onMessage({ t: "self", self: selfState() }, 0);
    session.useSkill("strike");
    expect(sender.last("use_skill")?.target).toBe("m1");
  });

  it("aucun monstre à portée ni cible d'auto : rien n'est envoyé ; un monstre qui rentre ne compte pas", () => {
    const sender = new FakeSender();
    const session = new GameSession(sender);
    session.onMessage(welcome(), 0);
    session.onMessage(snapshot(1, [entity("me", 5, 5), monster("far", 12, 12), monster("home", 5.5, 5, "imp", { evading: true })]), 0);
    expect(session.useSkill("strike")).toBe("no_target");
    expect(session.state.notices.at(-1)?.text).toBe("Frappe : aucun monstre à portée");
    // Sélectionné mais en train de rentrer : ignoré.
    session.select("home");
    expect(session.useSkill("strike", 100)).toBe("no_target");
    // La cible de l'auto-combat suffit, même hors de portée : le serveur tranche.
    session.onMessage({ t: "self", self: selfState({ autoCombat: { ...selfState().autoCombat, enabled: true, target: "far" } }) }, 0);
    expect(session.useSkill("strike", 200)).toBe("sent");
    expect(sender.last("use_skill")?.target).toBeNull();
  });

  it("recharge globale : refus local", () => {
    const { sender, session } = readySession({ globalCooldownUntil: SERVER_TIME + 400 });
    expect(session.useSkill("strike")).toBe("cooldown");
    expect(sender.count("use_skill")).toBe(0);
  });

  it("set_build, reset_attributes, evolve, learn_skill, reset_skills : envoyés hors combat, refusés localement en combat", () => {
    const { sender, session } = readySession();
    expect(session.setBuild(0)).toBe(false);
    expect(session.setBuild(2)).toBe(true);
    expect(sender.last("set_build")).toEqual({ t: "set_build", build: 2 });
    expect(validateClientMessage(sender.last("set_build")!)).toBeNull();
    expect(validateClientMessage({ t: "set_build", build: 3 } as never)).not.toBeNull();
    expect(session.resetAttributes()).toBe(true);
    expect(validateClientMessage(sender.last("reset_attributes")!)).toBeNull();
    expect(session.evolve("bulwark")).toBe(true);
    expect(validateClientMessage(sender.last("evolve")!)).toBeNull();
    expect(session.learnSkill("bash")).toBe(true);
    expect(sender.last("learn_skill")).toEqual({ t: "learn_skill", skill: "bash" });
    expect(session.resetSkills("base")).toBe(true);
    expect(validateClientMessage(sender.last("reset_skills")!)).toBeNull();
    session.onMessage({ t: "self", self: selfState({ inCombat: true }) }, 0);
    expect(session.setBuild(1)).toBe(false);
    expect(session.resetAttributes()).toBe(false);
    expect(session.resetSkills("base")).toBe(false);
    expect(session.state.notices.at(-1)?.text).toBe("Impossible en combat");
  });

  it("compétence sur soi : cible nulle ; sur un allié : allié sélectionné sinon soi", () => {
    const { sender, session } = readySession({ skills: { base: { levels: { oak: 1, mend: 1 }, points: 0 }, evolution: null } });
    const cfg = session.state.me!.autoCombat.config;
    cfg.skillOrder = ["oak", "mend"];
    session.useSkill("oak");
    expect(sender.last("use_skill")).toEqual({ t: "use_skill", skill: "oak", target: null });
    session.useSkill("mend");
    expect(sender.last("use_skill")?.target).toBe("me");
    session.select("ally");
    session.useSkill("mend");
    expect(sender.last("use_skill")?.target).toBe("ally");
  });

  it("verrouillée ou en recharge : rien n'est envoyé, refus affiché", () => {
    const { sender, session } = readySession({ cooldownsUntil: { bash: SERVER_TIME + 3000 }, skills: { base: { levels: { bash: 1 }, points: 0 }, evolution: null } });
    expect(session.useSkill("oak")).toBe("locked");
    expect(session.useSkill("bash")).toBe("cooldown");
    expect(sender.count("use_skill")).toBe(0);
    expect(session.state.notices.map((n) => n.text)).toEqual(["Endurance : pas encore apprise", "Coup de bouclier : en recharge"]);
  });

  it("barre unique : une compétence apprise hors de la barre ne part pas ; bouton de soutien", () => {
    const { sender, session } = readySession({ skills: { base: { levels: { bash: 1, oak: 1 }, points: 0 }, evolution: null } });
    session.state.me!.autoCombat.config.skillOrder = ["bash"];
    expect(session.useSkill("oak")).toBe("locked");
    expect(sender.count("use_skill")).toBe(0);
    expect(session.useSupport()).toBe("locked");
    session.state.me!.autoCombat.config.supportOrder = ["oak"];
    expect(session.useSupport()).toBe("sent");
    expect(sender.last("use_support")).toEqual({ t: "use_support" });
  });

  it("K.O. : rien n'est envoyé", () => {
    const { sender, session } = readySession();
    session.onMessage({ t: "event", kind: "death", target: "me" }, 0);
    expect(session.useSkill("strike")).toBe("dead");
    expect(sender.count("use_skill")).toBe(0);
  });
});

describe("focus de l'auto-combat", () => {
  it("survol puis clic : un message par changement, survol prioritaire, retour à la sélection", () => {
    const { sender, session } = readySession();
    session.hover("m1");
    expect(sender.last("focus")).toEqual({ t: "focus", target: "m1" });
    session.hover("m1"); // inchangé
    expect(sender.count("focus")).toBe(1);
    session.update(FOCUS_MIN_INTERVAL_MS, { x: 0, y: 0 }, FOCUS_MIN_INTERVAL_MS);
    session.select("m2");
    session.hover(null);
    session.update(1, { x: 0, y: 0 }, FOCUS_MIN_INTERVAL_MS * 2 + 1);
    expect(sender.last("focus")).toEqual({ t: "focus", target: "m2" });
  });

  it("survol rapide : débit limité, mais le dernier état finit par partir", () => {
    const { sender, session } = readySession();
    session.update(1, { x: 0, y: 0 }, 1000);
    session.hover("m1");
    session.hover("m2");
    session.hover("m1");
    session.hover(null);
    expect(sender.count("focus")).toBe(1);
    session.update(1, { x: 0, y: 0 }, 1000 + FOCUS_MIN_INTERVAL_MS);
    expect(sender.last("focus")).toEqual({ t: "focus", target: null });
    expect(sender.count("focus")).toBe(2);
  });

  it("un joueur ou un monstre mort ne devient pas le focus ; la mort de la cible l'efface", () => {
    const { sender, session } = readySession();
    session.hover("ally");
    expect(sender.count("focus")).toBe(0);
    session.select("m1");
    expect(sender.last("focus")?.target).toBe("m1");
    session.onMessage({ t: "event", kind: "death", target: "m1" }, 0);
    expect(session.focus.effective).toBeNull();
  });
});

describe("auto-combat", () => {
  it("bascule optimiste, confirmée par self", () => {
    const { sender, session } = readySession();
    session.toggleAuto(0);
    expect(sender.last("auto_toggle")).toEqual({ t: "auto_toggle", enabled: true });
    expect(session.state.auto.enabled).toBe(true);
    expect(session.state.auto.hasPending).toBe(true);
    session.onMessage({ t: "self", self: selfState({ autoCombat: { enabled: true, config: selfState().autoCombat.config, target: null } }) }, 10);
    expect(session.state.auto.hasPending).toBe(false);
    session.toggleAuto(20);
    expect(sender.last("auto_toggle")).toEqual({ t: "auto_toggle", enabled: false });
  });

  it("sélection des monstres en un clic : tous → un type → plusieurs → tous", () => {
    const { sender, session } = readySession();
    session.toggleAutoTarget("imp");
    expect(sender.last("auto_config")?.config.targets).toEqual(["imp"]);
    session.toggleAutoTarget("wolf");
    expect(sender.last("auto_config")?.config.targets).toEqual(["imp", "wolf"]);
    session.toggleAutoTarget("imp");
    session.toggleAutoTarget("wolf");
    expect(sender.last("auto_config")?.config.targets).toBe("all");
    session.toggleAutoTarget("imp");
    session.targetAllMonsters();
    expect(sender.last("auto_config")?.config).toEqual({ skillOrder: ["bash", "oak"], supportOrder: [], targets: "all", potionBelowPct: null, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
  });

  it("configuration : seuil de potion borné à 0–100", () => {
    const { sender, session } = readySession();
    session.setAutoConfig({ skillOrder: ["bash", "strike"], supportOrder: [], targets: "all", potionBelowPct: 150, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    expect(sender.last("auto_config")?.config).toEqual({ skillOrder: ["bash", "strike"], supportOrder: [], targets: "all", potionBelowPct: 100, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
  });

  it("refus du serveur : retour à l'état serveur", () => {
    const { session } = readySession();
    session.toggleAutoTarget("imp");
    expect(session.state.auto.config.targets).toEqual(["imp"]);
    session.onMessage({ t: "rejected", action: "auto_config", reason: "invalid_target" }, 0);
    expect(session.state.auto.config.targets).toBe("all");
  });
});

describe("objets, attributs et chat", () => {
  it("equip, unequip, raise_attribute au coût de Ragnarok, sit", () => {
    // FOR 10 → 12 coûte 2 + 3 = 5 points.
    const { sender, session } = readySession({ unspentPoints: 5, attributes: { str: 10, agi: 1, vit: 1, int: 1, dex: 1, luk: 1 } });
    session.equip("it1");
    session.unequip("weapon");
    expect(session.raiseAttribute("str", 3)).toBe(false);
    expect(session.raiseAttribute("str", 2)).toBe(true);
    expect(session.sit(true)).toBe(true);
    expect(sender.sent.slice(-4)).toEqual([
      { t: "equip", item: "it1" },
      { t: "unequip", slot: "weapon" },
      { t: "raise_attribute", attribute: "str", amount: 2 },
      { t: "sit", sitting: true },
    ]);
  });

  it("raise_attribute : refus local au maximum", () => {
    const { sender, session } = readySession({ unspentPoints: 500, attributes: { str: 99, agi: 1, vit: 1, int: 1, dex: 1, luk: 1 } });
    expect(session.raiseAttribute("str", 1)).toBe(false);
    expect(sender.last("raise_attribute")).toBeUndefined();
  });

  it("chat : canal, nettoyage, limite de longueur", () => {
    const { sender, session } = readySession();
    expect(session.chat("zone", "   ")).toBe("invalid");
    expect(session.chat("zone", "x".repeat(LIMITS.chatMax + 1))).toBe("invalid");
    expect(session.chat("global", "  bon\u0007jour ")).toBe("sent");
    expect(sender.last("chat")).toEqual({ t: "chat", channel: "global", text: "bonjour" });
  });

  it("chat : débit local (seau à jetons de LIMITS)", () => {
    const { session } = readySession();
    const results = Array.from({ length: LIMITS.chatBurst + 1 }, () => session.chat("zone", "a", 0));
    expect(results.at(-1)).toBe("rate");
    expect(session.chatWaitMs(0)).toBeGreaterThan(0);
    expect(session.chat("zone", "a", 1000 / LIMITS.chatPerSecond)).toBe("sent");
  });

  it("rate_limited : messages facultatifs suspendus pendant retryAfterMs", () => {
    const { sender, session } = readySession();
    session.update(1, { x: 0, y: 0 }, 0);
    session.onMessage({ t: "error", code: "rate_limited", message: "", retryAfterMs: 5000 }, 1000);
    session.update(1, { x: 0, y: 0 }, 3000);
    expect(sender.count("ping")).toBe(1);
    expect(session.chat("zone", "a", 3000)).toBe("rate");
    session.update(1, { x: 0, y: 0 }, 6100);
    expect(sender.count("ping")).toBe(2);
  });

  it("tous les messages envoyés passent la validation stricte du serveur factice", () => {
    const { sender, session } = readySession({ level: 3, unspentPoints: 2 });
    session.update(TICK_MS * 2, { x: Math.SQRT1_2, y: -Math.SQRT1_2 }, 0);
    session.update(TICK_MS, { x: 0, y: 0 }, 100);
    session.moveTo({ x: 12.5, y: 3.5 });
    session.hover("m1");
    session.useSkill("strike");
    session.useSkill("oak");
    session.toggleAuto();
    session.toggleAutoTarget("imp");
    session.setAutoConfig({ skillOrder: ["strike"], supportOrder: [], targets: ["imp"], potionBelowPct: 40, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    session.equip("it1");
    session.unequip("head_top");
    session.craft("eq_ash_sword", 1, "fire");
    session.craft("eq_ash_sword", 0);
    session.refine("it1");
    session.forgeAffix("it1");
    session.insertSoul("it2", "it1");
    session.salvage("it1", 1);
    session.raiseAttribute("int");
    session.sit(true);
    session.chat("global", "salut");
    for (const m of sender.sent) expect(validateClientMessage(JSON.parse(JSON.stringify(m)))).toBeNull();
    expect(new Set(sender.sent.map((m) => m.t)).size).toBeGreaterThanOrEqual(16);
  });
});

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  onopen: SocketLike["onopen"] = null;
  onclose: SocketLike["onclose"] = null;
  onerror: SocketLike["onerror"] = null;
  onmessage: SocketLike["onmessage"] = null;
  send(d: string) {
    this.sent.push(d);
  }
  close(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
}

describe("connexion, reconnexion et codes de fermeture", () => {
  function setup() {
    const sockets: FakeSocket[] = [];
    const timers: { fn: () => void; ms: number }[] = [];
    const received: unknown[] = [];
    const closes: [number, boolean][] = [];
    let token: string | undefined;
    const conn = new Connection({
      url: "ws://test",
      hello: () =>
        token ? { t: "hello", protocol: PROTOCOL_VERSION, name: "Alix", token } : { t: "hello", protocol: PROTOCOL_VERSION, name: "Alix" },
      onMessage: (m) => received.push(m),
      onClose: (code, _reason, fatal) => closes.push([code, fatal]),
      createSocket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      setTimer: (fn, ms) => timers.push({ fn, ms }),
      clearTimer: () => {},
    });
    return { conn, sockets, timers, received, closes, setToken: (t: string) => (token = t) };
  }

  it("envoie hello à l'ouverture et décode les messages", () => {
    const { conn, sockets, received } = setup();
    conn.connect();
    sockets[0]!.open();
    expect(JSON.parse(sockets[0]!.sent[0]!)).toEqual({ t: "hello", protocol: PROTOCOL_VERSION, name: "Alix" });
    sockets[0]!.onmessage?.({ data: JSON.stringify({ t: "chat", channel: "zone", from: "a", text: "b" }) });
    sockets[0]!.onmessage?.({ data: "n'importe quoi" });
    expect(received).toEqual([{ t: "chat", channel: "zone", from: "a", text: "b" }]);
  });

  it("se reconnecte avec délai croissant et renvoie hello avec le jeton", () => {
    const { conn, sockets, timers, setToken } = setup();
    conn.connect();
    sockets[0]!.open();
    setToken("jeton-1");
    sockets[0]!.close();
    expect(conn.status).toBe("reconnecting");
    expect(timers[0]!.ms).toBe(1000);
    timers[0]!.fn();
    sockets[1]!.close();
    expect(timers[1]!.ms).toBe(2000);
    timers[1]!.fn();
    sockets[2]!.open();
    expect(conn.status).toBe("open");
    expect(JSON.parse(sockets[2]!.sent[0]!).token).toBe("jeton-1");
  });

  it.each([CLOSE_CODES.protocolMismatch, CLOSE_CODES.connectedElsewhere])("fermeture %i : pas de reconnexion", (code) => {
    const { conn, sockets, timers, closes } = setup();
    conn.connect();
    sockets[0]!.open();
    sockets[0]!.close(code);
    expect(conn.status).toBe("stopped");
    expect(timers).toHaveLength(0);
    expect(closes).toEqual([[code, true]]);
    // Reprise volontaire (bouton « Reprendre ici »).
    conn.connect();
    expect(sockets).toHaveLength(2);
  });

  it.each([CLOSE_CODES.rateExceeded, CLOSE_CODES.helloTimeout, CLOSE_CODES.serverShutdown])("fermeture %i : reconnexion", (code) => {
    const { conn, sockets, timers, closes } = setup();
    conn.connect();
    sockets[0]!.open();
    sockets[0]!.close(code);
    expect(conn.status).toBe("reconnecting");
    expect(timers).toHaveLength(1);
    expect(closes).toEqual([[code, false]]);
  });

  it("serveur plein : le délai conseillé (retryAfterMs) l'emporte sur le délai par défaut", () => {
    const { conn, sockets, timers } = setup();
    conn.connect();
    sockets[0]!.open();
    conn.deferNextAttempt(7000);
    sockets[0]!.close(CLOSE_CODES.serverFull);
    expect(timers[0]!.ms).toBe(7000);
    timers[0]!.fn();
    sockets[1]!.close();
    expect(timers[1]!.ms).toBe(2000); // le délai conseillé ne vaut que pour une tentative
  });

  it("stop : plus de reconnexion", () => {
    const { conn, sockets, timers } = setup();
    conn.connect();
    sockets[0]!.open();
    conn.stop();
    expect(conn.status).toBe("stopped");
    expect(timers).toHaveLength(0);
    expect(conn.send({ t: "ping", clientTime: 0 })).toBe(false);
  });

  it("délai plafonné", () => {
    expect(reconnectDelay(1)).toBe(1000);
    expect(reconnectDelay(4)).toBe(8000);
    expect(reconnectDelay(20)).toBe(15000);
  });
});
