import { describe, expect, it } from "vitest";
import type { DailyQuest } from "../../shared/protocol";
import { questsToClaim, questViews, resetText } from "../src/game/quests";
import { GameState } from "../src/game/state";
import { parseServerMessage } from "../src/net/messages";
import { entity, item, selfState, snapshot, welcome } from "./helpers";

function quest(extra: Partial<DailyQuest> = {}): DailyQuest {
  return {
    id: "q1",
    monsterType: "rime_boar",
    target: 30,
    kills: 12,
    claimed: false,
    reward: { currency: 60, xp: 420, jobXp: 40, item: { item: "rime_tusk", name: "Défense givrée", rarity: "common", quantity: 3 } },
    ...extra,
  };
}

describe("contrat 2.4 : coffre", () => {
  it("welcome et storage remplissent le coffre ; une trame mal formée est ignorée", () => {
    const s = new GameState();
    s.handle(welcome({ storage: [item("a")], storageSize: 100 }), 0);
    expect(s.storage.map((i) => i.uid)).toEqual(["a"]);
    expect(s.storageSize).toBe(100);
    const msg = parseServerMessage(JSON.stringify({ t: "storage", items: [item("b")] }));
    s.handle(msg!, 0);
    expect(s.storage.map((i) => i.uid)).toEqual(["b"]);
    expect(parseServerMessage(JSON.stringify({ t: "storage", items: [{ nope: 1 }] }))).toBeNull();
  });

  it("portée des PNJ d'après le dernier instantané", () => {
    const s = new GameState();
    s.handle(welcome(), 0);
    const npc = entity("npc1", 5.5, 5.5, { kind: "npc", npcRole: "storage", name: "Gardienne" });
    s.handle(snapshot(1, [entity("me", 7.5, 5.5), npc]), 0);
    expect(s.npcInReach("storage")).toBe(true);
    expect(s.npcInReach("quests")).toBe(false);
    s.handle(snapshot(2, [entity("me", 12.5, 5.5), npc]), 0);
    expect(s.npcInReach("storage")).toBe(false);
  });
});

describe("contrat 2.4 : quêtes journalières", () => {
  it("vue : nom du monstre connu hors zone, statut, récompense", () => {
    const v = questViews([quest(), quest({ id: "q2", kills: 30 }), quest({ id: "q3", kills: 30, claimed: true })]);
    expect(v.map((q) => q.status)).toEqual(["running", "done", "claimed"]);
    expect(v[0]!.monster).toBe("Grisgivre");
    expect(v[0]!.reward).toBe("60 ◉ · 420 XP · Défense givrée ×3");
    expect(questsToClaim([quest({ kills: 30 }), quest()])).toBe(1);
    expect(resetText(3_600_000 * 5 + 60_000 * 12, 0)).toBe("5 h 12 min");
    expect(resetText(0, 0)).toBe("");
  });

  it("quest_reward décodé, annoncé, refus traduits", () => {
    const s = new GameState();
    s.handle(welcome({ self: selfState({ quests: [quest({ kills: 30 })], questsResetAt: 1 }) }), 0);
    const raw = { t: "quest_reward", quest: "q1", currency: 60, xp: 420, items: [item("t", { name: "Défense givrée", quantity: 3 })] };
    const msg = parseServerMessage(JSON.stringify(raw));
    expect(msg).toEqual(raw);
    s.handle(msg!, 0);
    expect(s.notices.at(-1)!.text).toBe("Quête rendue (Grisgivre) : +60 ◉, +420 XP, Défense givrée ×3");
    expect(parseServerMessage(JSON.stringify({ ...raw, xp: "x" }))).toBeNull();
    s.handle({ t: "rejected", action: "quest_claim", reason: "too_far" }, 0);
    expect(s.notices.at(-1)!.text).toBe("Trop loin : approchez-vous du PNJ");
  });
});
