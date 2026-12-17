import { describe, expect, it } from "vitest";
import type { ClientMessage, DailyQuest } from "../../shared/protocol";
import { validateClientMessage } from "../dev/mock/validate";
import { questTracker, withQuestRest } from "../src/game/quests";
import { REJECT_TEXT } from "../src/game/labels";
import { GameSession } from "../src/game/session";
import { openZone, selfState, welcome } from "./helpers";

function quest(id: string, monsterType: string, kills: number, target: number, claimed = false): DailyQuest {
  return {
    id,
    monsterType,
    target,
    kills,
    claimed,
    reward: { currency: 60, xp: 420, jobXp: 40, item: { item: "rime_tusk", name: "Défense givrée", rarity: "common", quantity: 3 } },
  };
}

describe("contrat 2.6 : quêtes automatisées", () => {
  const quests = [quest("q1", "iron_wolf", 3, 50), quest("q2", "moss_wight", 224, 224), quest("q3", "rime_boar", 10, 97)];

  it("encart : rien tant que les quêtes ne sont pas prises ; ensuite la plus faible pas rendue", () => {
    expect(questTracker(selfState({ quests, questsTaken: false }))).toBeNull();
    const t = questTracker(selfState({ quests, questsTaken: true, questAuto: true }))!;
    expect(t.text).toBe("Rendre la quête : Vættelin des mousses");
    expect(t.done).toBe(true);
    expect(t.auto).toBe(true);
    const next = questTracker(selfState({ quests: [quests[0]!, { ...quests[1]!, claimed: true }, quests[2]!], questsTaken: true, questAuto: false }))!;
    expect(next.text).toBe("Vaincre 97 × Grisgivre");
    expect(next.kills).toBe(10);
    expect(next.auto).toBe(false);
    expect(questTracker(selfState({ quests: quests.map((q) => ({ ...q, claimed: true })), questsTaken: true }))).toBeNull();
  });

  it("encart : le repos de l'automatisation est affiché (assis, PV), pas en pause", () => {
    const t = questTracker(selfState({ quests, questsTaken: true, questAuto: true }));
    expect(withQuestRest(t, { hp: 28.4, maxHp: 61, sitting: true })!.resting).toEqual({ hp: 28, maxHp: 61 });
    expect(withQuestRest(t, { hp: 28, maxHp: 61 })!.resting).toBeNull();
    const paused = questTracker(selfState({ quests, questsTaken: true, questAuto: false }));
    expect(withQuestRest(paused, { hp: 28, maxHp: 61, sitting: true })!.resting).toBeNull();
    expect(withQuestRest(null, undefined)).toBeNull();
  });

  it("intentions quest_take et quest_auto, valides pour le factice ; refus traduit", () => {
    const sent: ClientMessage[] = [];
    const session = new GameSession({ isOpen: true, send: (m: ClientMessage) => (sent.push(m), true) });
    session.onMessage(welcome({ self: selfState(), zone: openZone(20, 20, []) }), 0);
    expect(session.takeQuests()).toBe(true);
    expect(session.setQuestAuto(true)).toBe(true);
    expect(sent.slice(-2)).toEqual([{ t: "quest_take" }, { t: "quest_auto", enabled: true }]);
    for (const m of sent.slice(-2)) expect(validateClientMessage(m)).toBeNull();
    expect(validateClientMessage({ t: "quest_auto" })).not.toBeNull();
    expect(REJECT_TEXT.quests_not_taken).toMatch(/messagère/);
  });
});
