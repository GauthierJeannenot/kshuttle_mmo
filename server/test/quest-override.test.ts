/**
 * Surcharge de test du nombre de victoires (QUEST_KILLS_OVERRIDE, test de bout en bout) :
 * remplace le calibrage tant qu'elle est posée, et le calibrage revient ensuite.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { questTarget, setQuestKillsOverride } from "../src/quests.ts";

describe("surcharge des victoires de quête", () => {
  afterEach(() => setQuestKillsOverride(null));

  it("remplace le calibrage, puis le rend", () => {
    const calibrated = questTarget("moss_wight", 5);
    setQuestKillsOverride(3);
    assert.equal(questTarget("moss_wight", 5), 3);
    assert.equal(questTarget("cave_troll", 1), 3);
    setQuestKillsOverride(null);
    assert.equal(questTarget("moss_wight", 5), calibrated);
  });

  it("refuse une valeur non entière ou nulle", () => {
    assert.throws(() => setQuestKillsOverride(0));
    assert.throws(() => setQuestKillsOverride(2.5));
  });
});
