/**
 * Contrat 2.12 : affichage des effets d'état et réglage du soin automatique.
 */
import { describe, expect, it } from "vitest";
import { CURABLE_AILMENTS, STATUS_AILMENTS } from "../../shared/protocol";
import { DEFAULT_AUTO_CONFIG, sameConfig } from "../src/game/autocombat";
import { AILMENT_TEXT, ailmentText } from "../src/game/labels";

describe("effets d'état", () => {
  it("chaque état a un libellé ; la liste en cours est jointe", () => {
    for (const a of STATUS_AILMENTS) expect(AILMENT_TEXT[a]).toBeTruthy();
    expect(ailmentText([{ ailment: "poison", until: 1 }, { ailment: "blind", until: 2 }])).toBe("Empoisonné · Aveuglé");
    expect(ailmentText(undefined)).toBe("");
  });

  it("soin automatique : tous les états soignables par défaut, comparés comme un ensemble", () => {
    expect(DEFAULT_AUTO_CONFIG.cureAilments).toEqual([...CURABLE_AILMENTS]);
    const a = { ...DEFAULT_AUTO_CONFIG, cureAilments: ["poison", "curse"] as const };
    const b = { ...DEFAULT_AUTO_CONFIG, cureAilments: ["curse", "poison"] as const };
    expect(sameConfig({ ...a, cureAilments: [...a.cureAilments] }, { ...b, cureAilments: [...b.cureAilments] })).toBe(true);
    expect(sameConfig(DEFAULT_AUTO_CONFIG, { ...DEFAULT_AUTO_CONFIG, cureAilments: [] })).toBe(false);
  });
});
