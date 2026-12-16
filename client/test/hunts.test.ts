import { describe, expect, it } from "vitest";
import { cycleLength, huntView, rewardText, tierKills } from "../src/game/hunts";
import { parseServerMessage } from "../src/net/messages";
import { GameState } from "../src/game/state";
import { HUNT, item, welcome } from "./helpers";

describe("paliers de chasse (calculs du contrat)", () => {
  it("cycles de plus en plus longs, seuils arrondis", () => {
    expect(cycleLength(HUNT, 0)).toBe(20);
    expect(cycleLength(HUNT, 1)).toBe(25);
    expect(tierKills(HUNT, 0)).toEqual([5, 10, 15, 20]);
    expect(tierKills(HUNT, 1)).toEqual([6, 13, 19, 25]);
  });

  it("prochain palier selon la progression", () => {
    expect(huntView(HUNT, undefined).next).toEqual({ kills: 5, reward: HUNT.tiers[0]!.reward });
    const v = huntView(HUNT, { kills: 12, cycles: 1 });
    expect(v).toMatchObject({ kills: 12, cycles: 1, cycleLength: 25 });
    expect(v.next?.kills).toBe(13);
    expect(rewardText(v.next!.reward)).toBe("70 ◉");
    expect(rewardText(HUNT.tiers[0]!.reward)).toBe("Alliage");
  });
});

describe("hunt_reward", () => {
  it("décodé, puis annoncé en notification et dans le chat", () => {
    const raw = { t: "hunt_reward", monsterType: "imp", kills: 10, items: [], currency: 70 };
    const msg = parseServerMessage(JSON.stringify(raw));
    expect(msg).toEqual(raw);
    expect(parseServerMessage(JSON.stringify({ ...raw, kills: "x" }))).toBeNull();
    const s = new GameState();
    s.handle(welcome(), 0);
    s.handle(msg!, 5);
    expect(s.notices.at(-1)?.text).toBe("Palier de chasse (Lutin, 10 victoires) : +70 ◉");
    expect(s.chat.at(-1)?.text).toContain("+70 ◉");
    s.handle({ t: "hunt_reward", monsterType: "imp", kills: 20, items: [item("soul", { name: "Âme de lutin", kind: "soul" })] }, 6);
    expect(s.notices.at(-1)?.text).toBe("Palier de chasse (Lutin, 20 victoires) : Âme de lutin");
  });
});
