import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LIMITS } from "../../shared/protocol.ts";
import { parseClientMessage } from "../src/validate.ts";

const ok = (raw: unknown) => {
  const r = parseClientMessage(typeof raw === "string" ? raw : JSON.stringify(raw));
  assert.equal(r.ok, true, r.ok ? "" : r.reason);
  return r.ok ? r.msg : null;
};
const bad = (raw: unknown) => {
  const r = parseClientMessage(typeof raw === "string" ? raw : JSON.stringify(raw));
  assert.equal(r.ok, false, `accepté à tort : ${JSON.stringify(raw)}`);
};

const cfg = { skillOrder: ["ash_arrow"], supportOrder: [], targets: "all", potionBelowPct: null, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" };

describe("validation des messages entrants", () => {
  it("hello : nom normalisé, jeton optionnel, bornes du contrat", () => {
    assert.deepEqual(ok({ t: "hello", protocol: 2, name: " Bob ", token: "abc" }), { t: "hello", protocol: 2, name: "Bob", token: "abc" });
    assert.deepEqual(ok({ t: "hello", protocol: 2, name: "Al" }), { t: "hello", protocol: 2, name: "Al" });
    bad({ t: "hello", protocol: 2, name: "A" });
    bad({ t: "hello", protocol: 2, name: "x".repeat(LIMITS.nameMax + 1) });
    bad({ t: "hello", protocol: 2, name: "Bo\nb" });
    bad({ t: "hello", protocol: 2, name: "Bob", token: null });
    bad({ t: "hello", protocol: "2", name: "Bob" });
  });

  it("move : seq entier positif, dir de norme au plus 1,001", () => {
    assert.deepEqual(ok({ t: "move", seq: 0, dir: { x: 0, y: 0 } }), { t: "move", seq: 0, dir: { x: 0, y: 0 } });
    ok({ t: "move", seq: 3, dir: { x: 0.6, y: 0.8 } });
    ok({ t: "move", seq: 3, dir: { x: 1.0005, y: 0 } });
    bad({ t: "move", seq: 3, dir: { x: 1, y: 1 } });
    bad({ t: "move", seq: -1, dir: { x: 0, y: 0 } });
    bad({ t: "move", seq: 1.5, dir: { x: 0, y: 0 } });
    bad({ t: "move", seq: 1, dir: { x: 0, y: 0, z: 0 } });
    bad({ t: "move", seq: 1, dir: { x: 0 } });
  });

  it("move_to, use_skill, focus", () => {
    assert.deepEqual(ok({ t: "move_to", pos: { x: 3.5, y: 4 } }), { t: "move_to", pos: { x: 3.5, y: 4 } });
    bad({ t: "move_to", pos: { x: "3", y: 4 } });
    ok({ t: "use_skill", skill: "ash_arrow", target: "m1" });
    ok({ t: "use_skill", skill: "oak_wall", target: null });
    bad({ t: "use_skill", skill: "ash_arrow" });
    bad({ t: "use_skill", skill: "", target: null });
    ok({ t: "focus", target: null });
    ok({ t: "focus", target: "m3" });
    bad({ t: "focus", target: 3 });
  });

  it("auto_toggle et auto_config", () => {
    ok({ t: "auto_toggle", enabled: true });
    bad({ t: "auto_toggle", enabled: "oui" });
    assert.deepEqual(ok({ t: "auto_config", config: cfg }), { t: "auto_config", config: cfg });
    ok({ t: "auto_config", config: { ...cfg, targets: ["moss_wight"], potionBelowPct: 40, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" } });
    ok({ t: "auto_config", config: { ...cfg, potionBelowPct: 0, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" } });
    ok({ t: "auto_config", config: { ...cfg, potionBelowPct: 100, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" } });
    bad({ t: "auto_config", config: { ...cfg, potionBelowPct: -1, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" } });
    bad({ t: "auto_config", config: { ...cfg, potionBelowPct: 101, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" } });
    bad({ t: "auto_config", config: { ...cfg, potionBelowPct: 30.5 } });
    bad({ t: "auto_config", config: { ...cfg, targets: "some" } });
    bad({ t: "auto_config", config: { ...cfg, skillOrder: ["a", "a"] } });
    bad({ t: "auto_config", config: { ...cfg, extra: 1 } });
    bad({ t: "auto_config", config: { skillOrder: [], supportOrder: [], targets: "all" } });
    ok({ t: "auto_config", config: { ...cfg, restBelowPct: null, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" } });
    ok({ t: "auto_config", config: { ...cfg, bosses: "focus" } });
    bad({ t: "auto_config", config: { ...cfg, bosses: "always" } });
    const { bosses: _b, ...noBosses } = cfg;
    bad({ t: "auto_config", config: noBosses });
    bad({ t: "auto_config", config: { ...cfg, restBelowPct: 0 } });
    bad({ t: "auto_config", config: { ...cfg, restBelowPct: 100 } });
    bad({ t: "auto_config", config: { skillOrder: [], supportOrder: [], targets: "all", potionBelowPct: null } });
  });

  it("equip, unequip, raise_attribute, sit", () => {
    ok({ t: "equip", item: "uid-1" });
    ok({ t: "unequip", slot: "weapon" });
    bad({ t: "unequip", slot: "tail" });
    ok({ t: "raise_attribute", attribute: "str", amount: 3 });
    ok({ t: "raise_attribute", attribute: "luk", amount: 98 });
    bad({ t: "raise_attribute", attribute: "luck", amount: 3 });
    bad({ t: "raise_attribute", attribute: "str", amount: 0 });
    bad({ t: "raise_attribute", attribute: "str", amount: 99 });
    bad({ t: "raise_attribute", attribute: "str", amount: 1.5 });
    bad({ t: "assign_points", stat: "attack", points: 3 });
    ok({ t: "sit", sitting: true });
    bad({ t: "sit", sitting: 1 });
    bad({ t: "sit" });
  });

  it("chat : canal zone, global ou groupe, texte borné", () => {
    assert.deepEqual(ok({ t: "chat", channel: "global", text: "  salut " }), { t: "chat", channel: "global", text: "salut" });
    ok({ t: "chat", channel: "zone", text: "x".repeat(LIMITS.chatMax) });
    bad({ t: "chat", channel: "zone", text: "x".repeat(LIMITS.chatMax + 1) });
    ok({ t: "chat", channel: "party", text: "salut" });
    bad({ t: "chat", channel: "guild", text: "salut" });
    bad({ t: "chat", text: "salut" });
    bad({ t: "chat", channel: "zone", text: "   " });
  });

  it("groupes : noms bornés, réponse booléenne", () => {
    assert.deepEqual(ok({ t: "party_invite", name: "  Bob " }), { t: "party_invite", name: "Bob" });
    ok({ t: "party_kick", name: "Bob" });
    ok({ t: "party_leave" });
    assert.deepEqual(ok({ t: "party_answer", from: "Alice", accept: false }), { t: "party_answer", from: "Alice", accept: false });
    bad({ t: "party_invite", name: "B" });
    bad({ t: "party_invite", name: "x".repeat(LIMITS.nameMax + 1) });
    bad({ t: "party_kick" });
    bad({ t: "party_leave", name: "Bob" });
    bad({ t: "party_answer", from: "Alice", accept: "oui" });
    bad({ t: "party_answer", accept: true });
  });

  it("rejette types inconnus, champs en trop, JSON invalide", () => {
    bad("{oops");
    bad("[]");
    bad({ t: "attack", target: "m1" });
    bad({ t: "ping", clientTime: 1, extra: true });
    ok({ t: "ping", clientTime: 1 });
  });
});
