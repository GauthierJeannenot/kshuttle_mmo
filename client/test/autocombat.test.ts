import { describe, expect, it } from "vitest";
import { PENDING_CONFIG_TIMEOUT_MS } from "../src/config";
import {
  AutoCombatModel,
  clampPotionPct,
  moveSkill,
  reorderSkill,
  sameConfig,
  skillOrderView,
  toggleSkillInOrder,
  toggleTargetType,
} from "../src/game/autocombat";

import type { StatusAilment } from "../../shared/protocol";
const config = { skillOrder: ["a", "b", "c"], supportOrder: [], targets: "all" as const, potionBelowPct: null, restBelowPct: 50, hunt: { mode: "zone" as const }, cureAilments: [] as StatusAilment[], bosses: "avoid" as const };

describe("ordre des compétences", () => {
  it("glisser-déposer : déplace un élément d'un indice à un autre", () => {
    expect(reorderSkill(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(reorderSkill(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(reorderSkill(["a", "b"], 1, 99)).toEqual(["a", "b"]);
    expect(reorderSkill(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });

  it("flèches : monte ou descend d'un cran, bornées", () => {
    expect(moveSkill(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveSkill(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveSkill(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(moveSkill(["a", "b", "c"], "z", 1)).toEqual(["a", "b", "c"]);
  });

  it("inclure ou retirer une compétence de la rotation", () => {
    expect(toggleSkillInOrder(["a", "b"], "a")).toEqual(["b"]);
    expect(toggleSkillInOrder(["b"], "a")).toEqual(["b", "a"]);
  });

  it("vue de l'onglet : rotation d'abord, puis les compétences hors rotation ; ignore l'inconnu", () => {
    expect(skillOrderView(["c", "x", "a"], ["a", "b", "c"])).toEqual([
      { id: "c", enabled: true },
      { id: "a", enabled: true },
      { id: "b", enabled: false },
    ]);
  });
});

describe("sélection des monstres", () => {
  it("depuis « tous », un clic ne garde que ce type ; une sélection vidée revient à « tous »", () => {
    expect(toggleTargetType("all", "imp")).toEqual(["imp"]);
    expect(toggleTargetType(["imp"], "wolf")).toEqual(["imp", "wolf"]);
    expect(toggleTargetType(["imp", "wolf"], "imp")).toEqual(["wolf"]);
    expect(toggleTargetType(["wolf"], "wolf")).toBe("all");
  });

  it("seuil de potion", () => {
    expect(clampPotionPct(null)).toBeNull();
    expect(clampPotionPct(0)).toBe(0);
    expect(clampPotionPct(-5)).toBe(0);
    expect(clampPotionPct(42.4)).toBe(42);
    expect(clampPotionPct(100)).toBe(100);
    expect(clampPotionPct(150)).toBe(100);
    expect(clampPotionPct(Number.NaN)).toBeNull();
  });

  it("comparaison de configurations : types comparés comme un ensemble", () => {
    expect(sameConfig({ ...config, targets: ["a", "b"] }, { ...config, targets: ["b", "a"] })).toBe(true);
    expect(sameConfig({ ...config, targets: ["a"] }, config)).toBe(false);
    expect(sameConfig(config, { ...config, skillOrder: ["b", "a", "c"] })).toBe(false);
    expect(sameConfig(config, { ...config, bosses: "focus" })).toBe(false);
  });
});

describe("état affiché de l'auto-combat", () => {
  it("demande en attente affichée tout de suite, confirmée par le serveur", () => {
    const m = new AutoCombatModel();
    m.onServer({ enabled: false, config });
    m.requestConfig({ ...config, targets: ["imp"] }, 0);
    expect(m.config.targets).toEqual(["imp"]);
    // Un `self` intermédiaire (autre changement) ne fait pas oublier la demande.
    m.onServer({ enabled: false, config });
    expect(m.config.targets).toEqual(["imp"]);
    m.onServer({ enabled: false, config: { ...config, targets: ["imp"] } });
    expect(m.hasPending).toBe(false);
  });

  it("demande sans réponse : abandonnée après le délai", () => {
    const m = new AutoCombatModel();
    m.requestEnabled(true, 0);
    m.expire(PENDING_CONFIG_TIMEOUT_MS - 1);
    expect(m.enabled).toBe(true);
    m.expire(PENDING_CONFIG_TIMEOUT_MS + 1);
    expect(m.enabled).toBe(false);
  });

  it("la configuration affichée est une copie (pas de modification par effet de bord)", () => {
    const m = new AutoCombatModel();
    const server = { enabled: true, config: { ...config, skillOrder: ["a"] } };
    m.onServer(server);
    server.config.skillOrder.push("z");
    expect(m.config.skillOrder).toEqual(["a"]);
  });
});
