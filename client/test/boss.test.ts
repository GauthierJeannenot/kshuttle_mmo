import { describe, expect, it } from "vitest";
import type { BossStatus, MonsterTypeInfo } from "../../shared/protocol";
import { GameState } from "../src/game/state";
import { parseServerMessage } from "../src/net/messages";
import { bossLines } from "../src/ui/boss-frame";
import { HUNT, item, monster, openZone, welcome } from "./helpers";

const BOSS: MonsterTypeInfo = {
  id: "eldklo",
  name: "Eldkló",
  minLevel: 30,
  maxLevel: 30,
  level: 30,
  element: "fire",
  elementLevel: 1,
  race: "brute",
  size: "large",
  aggressive: false,
  assist: false,
  immobile: false,
  boss: true,
  mvp: true,
  escort: false,
  hunt: { ...HUNT, tiers: [] },
};

function status(extra: Partial<BossStatus> = {}): BossStatus {
  return { monsterType: "eldklo", alive: true, respawnMinMs: 7_200_000, respawnMaxMs: 7_800_000, ...extra };
}

function zoneWithBoss(s: BossStatus) {
  const z = openZone();
  return { ...z, monsterTypes: [...z.monsterTypes, BOSS], bosses: [s] };
}

describe("contrat 2.13 : boss de zone", () => {
  it("décode boss_status, mvp et mvp_reward", () => {
    expect(parseServerMessage(JSON.stringify({ t: "boss_status", status: status() }))?.t).toBe("boss_status");
    expect(parseServerMessage(JSON.stringify({ t: "mvp", monsterType: "eldklo", party: ["a"], mvp: "a" }))?.t).toBe("mvp");
    expect(parseServerMessage(JSON.stringify({ t: "mvp_reward", monsterType: "eldklo", xp: 10, items: [item("x")] }))?.t).toBe("mvp_reward");
    expect(parseServerMessage(JSON.stringify({ t: "mvp", monsterType: "eldklo" }))).toBeNull();
  });

  it("met à jour la zone sur boss_status et annonce le MVP", () => {
    const st = new GameState();
    st.handle(welcome({ zone: zoneWithBoss(status()) }), 0);
    const tomb = { pos: { x: 5, y: 5 }, diedAt: 1000, party: ["Astrid", "Bjorn"], mvp: "Astrid" };
    st.handle({ t: "boss_status", status: status({ alive: false, tomb }) }, 10);
    expect(st.zone?.bosses).toEqual([status({ alive: false, tomb })]);
    st.handle({ t: "mvp", monsterType: "eldklo", party: ["Astrid", "Bjorn"], mvp: "Astrid" }, 20);
    expect(st.chat.at(-1)?.text).toContain("MVP : Astrid");
    st.handle({ t: "boss_status", status: status() }, 30);
    expect(st.chat.at(-1)?.text).toContain("Eldkló est apparu");
    st.handle({ t: "mvp_reward", monsterType: "eldklo", xp: 1613, items: [] }, 40);
    expect(st.notices.at(-1)?.text).toContain("+1613 XP");
  });

  it("bandeau : barre de PV en vue, tombe et délai de réapparition sinon", () => {
    const types = new Map([[BOSS.id, BOSS]]);
    const seen = bossLines([status()], [monster("b", 3, 3, "eldklo", { hp: 250, maxHp: 1000 })], types, 0);
    expect(seen[0]).toMatchObject({ hp: 0.25, text: "Eldkló · 25 %" });
    expect(bossLines([status()], [], types, 0)[0]!.hp).toBeNull();
    const tomb = { pos: { x: 5, y: 5 }, diedAt: 0, party: ["Astrid"], mvp: "Astrid" };
    const dead = bossLines([status({ alive: false, tomb })], [], types, 60 * 60_000)[0]!;
    expect(dead.text).toBe("Tombe de Eldkló · réapparition dans 60 à 70 min");
    expect(dead.title).toContain("MVP : Astrid");
  });
});
