import assert from "node:assert/strict";
import { describe, it } from "node:test";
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

describe("validation des messages entrants", () => {
  it("accepte les messages conformes au contrat", () => {
    assert.deepEqual(ok({ t: "hello", protocol: 1, name: "Alice" }), { t: "hello", protocol: 1, name: "Alice" });
    assert.deepEqual(ok({ t: "hello", protocol: 1, name: " Bob ", token: "abc" }), {
      t: "hello",
      protocol: 1,
      name: "Bob",
      token: "abc",
    });
    ok({ t: "move", seq: 0, dir: { x: 0, y: 0 } });
    ok({ t: "move", seq: 42, dir: { x: Math.SQRT1_2, y: -Math.SQRT1_2 } });
    ok({ t: "attack", target: "m1" });
    assert.deepEqual(ok({ t: "chat", text: "  salut  " }), { t: "chat", text: "salut" });
    ok({ t: "ping", clientTime: 123.5 });
  });

  it("rejette ce qui n'est pas un objet JSON", () => {
    bad("pas du json");
    bad("[]");
    bad("null");
    bad("42");
    bad('"hello"');
  });

  it("rejette un type inconnu ou absent", () => {
    bad({ protocol: 1 });
    bad({ t: "teleport", x: 1 });
    bad({ t: "toString" });
    bad({ t: 3 });
  });

  it("rejette les champs manquants ou en trop", () => {
    bad({ t: "hello", protocol: 1 });
    bad({ t: "hello", protocol: 1, name: "A", admin: true });
    bad({ t: "move", seq: 1 });
    bad({ t: "move", seq: 1, dir: { x: 0, y: 0 }, pos: { x: 3, y: 3 } });
    bad({ t: "move", seq: 1, dir: { x: 0, y: 0, z: 0 } });
    bad({ t: "attack" });
    bad({ t: "ping" });
  });

  it("rejette les mauvais types et valeurs hors bornes", () => {
    bad({ t: "hello", protocol: "1", name: "A" });
    bad({ t: "hello", protocol: 1.5, name: "A" });
    bad({ t: "hello", protocol: 1, name: "" });
    bad({ t: "hello", protocol: 1, name: "   " });
    bad({ t: "hello", protocol: 1, name: "x".repeat(17) });
    bad({ t: "hello", protocol: 1, name: "a\u0000b" });
    bad({ t: "hello", protocol: 1, name: "A", token: 5 });
    bad({ t: "hello", protocol: 1, name: "A", token: "" });
    bad({ t: "hello", protocol: 1, name: "A", token: null });
    bad({ t: "move", seq: -1, dir: { x: 0, y: 0 } });
    bad({ t: "move", seq: 1.5, dir: { x: 0, y: 0 } });
    bad({ t: "move", seq: 1, dir: { x: 2, y: 0 } });
    bad({ t: "move", seq: 1, dir: { x: 1, y: 1 } });
    bad({ t: "move", seq: 1, dir: { x: "1", y: 0 } });
    bad({ t: "move", seq: 1, dir: [1, 0] });
    bad('{"t":"move","seq":1,"dir":{"x":1e999,"y":0}}');
    bad({ t: "attack", target: "" });
    bad({ t: "attack", target: 12 });
    bad({ t: "attack", target: "m".repeat(65) });
    bad({ t: "chat", text: "" });
    bad({ t: "chat", text: "   " });
    bad({ t: "chat", text: "x".repeat(201) });
    bad({ t: "chat", text: "a\nb" });
    bad({ t: "ping", clientTime: "now" });
  });
});
