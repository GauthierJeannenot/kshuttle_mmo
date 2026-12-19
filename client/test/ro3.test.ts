/** Propositions tirées de Ragnarok 3 (contrat 2.24) côté client : faille, récompenses, heure de bonus, build conseillé. */
import { describe, expect, it } from "vitest";
import type { ReferenceBuildInfo, RiftState, ServerMessage } from "../../shared/protocol";
import { GameState } from "../src/game/state";
import { parseServerMessage } from "../src/net/messages";
import { riftLines } from "../src/ui/boss-frame";
import { referenceBuildsFor } from "../src/ui/character";
import { item, openZone, selfState, welcome } from "./helpers";

const RIFT_STATE: RiftState = { zone: "test", pos: { x: 5, y: 5 }, wave: 1, remaining: 10, until: 600_000 };

describe("faille", () => {
  it("messages décodés", () => {
    const msgs: ServerMessage[] = [
      { t: "rift", status: "open", rift: RIFT_STATE },
      { t: "rift_reward", xp: 120, items: [item("mat")] },
      { t: "boss_bonus", monsterType: "eldklo", kind: "first_hit", xp: 50, items: [] },
    ];
    for (const m of msgs) expect(parseServerMessage(JSON.stringify(m))).toEqual(m);
    expect(parseServerMessage(JSON.stringify({ t: "rift", status: "open" }))).toBeNull();
  });

  it("ouverture, vague, fermeture : état et annonces", () => {
    const state = new GameState();
    state.handle(welcome({ zone: openZone() }), 0);
    state.handle({ t: "rift", status: "open", rift: RIFT_STATE }, 0);
    expect(state.rift).toEqual(RIFT_STATE);
    expect(state.chat.at(-1)?.text).toMatch(/faille s'ouvre/);
    state.handle({ t: "rift", status: "wave", rift: { ...RIFT_STATE, wave: 2 } }, 0);
    expect(state.rift?.wave).toBe(2);
    state.handle({ t: "rift", status: "closed", rift: RIFT_STATE }, 0);
    expect(state.rift).toBeNull();
    expect(state.chat.at(-1)?.text).toMatch(/refermée/);
  });

  it("faille connue dès l'arrivée (welcome)", () => {
    const state = new GameState();
    state.handle(welcome({ rift: RIFT_STATE }), 0);
    expect(state.rift).toEqual(RIFT_STATE);
  });

  it("bandeau : vague et minutes ici, zone ailleurs", () => {
    expect(riftLines(null, "test", 0)).toEqual([]);
    expect(riftLines(RIFT_STATE, "test", 0)[0]!.text).toBe("Faille · vague 1/3 · 10 min");
    expect(riftLines({ ...RIFT_STATE, zone: "jarnvidr" }, "test", 0)[0]!.text).toBe("Faille ouverte à Járnviðr, Lisière · 10 min");
  });

  it("récompenses : avis avec XP et objets", () => {
    const state = new GameState();
    state.handle(welcome(), 0);
    state.handle({ t: "rift_reward", xp: 120, items: [item("mat")] }, 0);
    state.handle({ t: "boss_bonus", monsterType: "eldklo", kind: "last_hit", xp: 50, items: [] }, 0);
    const texts = state.notices.map((n) => n.text);
    expect(texts.some((t) => t.startsWith("Faille refermée : +120 XP"))).toBe(true);
    expect(texts.some((t) => t.includes("dernier coup : +50 XP"))).toBe(true);
  });
});

describe("heure de bonus", () => {
  it("décompte local seulement quand elle est allumée", () => {
    const state = new GameState();
    state.handle(welcome({ self: selfState({ bonus: { remainingMs: 60_000, active: true, resetAt: 0 } }) }), 1000);
    expect(state.bonusRemainingMs(11_000)).toBe(50_000);
    expect(state.bonusRemainingMs(100_000)).toBe(0);
    state.handle({ t: "self", self: selfState({ bonus: { remainingMs: 50_000, active: false, resetAt: 0 } }) }, 20_000);
    expect(state.bonusRemainingMs(90_000)).toBe(50_000);
  });
});

describe("build conseillé", () => {
  const build = (id: string, job: ReferenceBuildInfo["job"]): ReferenceBuildInfo => ({ id, job, label: id, attributes: {}, plan: [], skillOrder: [], supportOrder: [] });
  const all = [build("bulwark", "bulwark"), build("thunder", "thunder"), build("hunter", "hunter")];

  it("les deux évolutions avant l'évolution, la sienne ensuite", () => {
    expect(referenceBuildsFor(all, "guardian").map((b) => b.id)).toEqual(["bulwark", "thunder"]);
    expect(referenceBuildsFor(all, "thunder").map((b) => b.id)).toEqual(["thunder"]);
    expect(referenceBuildsFor(all, "mage")).toEqual([]);
  });
});
