import { describe, expect, it } from "vitest";
import { HOMUNCULUS, type HomunSkillInfo, type HomunState } from "../../shared/protocol";
import { GameState } from "../src/game/state";
import { parseServerMessage } from "../src/net/messages";
import { entityModelFor, HOMUN_MANIFEST } from "../src/render/character-manifest";
import { homunEvolveBlock, homunLearnBlock } from "../src/ui/homunculus";
import { item, welcome } from "./helpers";

function homun(extra: Partial<HomunState> = {}): HomunState {
  return {
    species: "eir",
    name: "Eirling",
    evolved: false,
    level: 9,
    xp: 0,
    xpToNext: 100,
    hp: 100,
    maxHp: 100,
    dead: false,
    summoned: true,
    hunger: 50,
    intimacy: HOMUNCULUS.intimacyStart,
    skillPoints: 3,
    skills: {},
    stats: { str: 1, agi: 1, vit: 1, int: 1, dex: 1, luk: 1, atk: 1, matk: 1, def: 1, mdef: 1, hit: 1, flee: 1, attackDelayMs: 1000 },
    ...extra,
  };
}

const HANDS: HomunSkillInfo = { id: "eir_hands", name: "Mains d'Eir", species: "eir", maxLevel: 5, levels: ["1", "2", "3", "4", "5"] };
const SURGE: HomunSkillInfo = { id: "eir_surge", name: "Élan d'Eir", species: "eir", maxLevel: 3, ultimate: true, requires: { skill: "eir_hands", level: 1 }, levels: ["1", "2", "3"] };
const MOON: HomunSkillInfo = { id: "hrafn_moon", name: "Lune", species: "hrafn", maxLevel: 5, levels: ["1"] };

describe("contrat 2.21 : homoncule de l'Alchimiste", () => {
  it("welcome garde les compétences d'homoncule ; renforts nommés sous homun:<id>", () => {
    const s = new GameState();
    s.handle(welcome({ homunSkills: [HANDS, SURGE] }), 0);
    expect(s.homunSkills.map((k) => k.id)).toEqual(["eir_hands", "eir_surge"]);
    expect(s.buffSkills().find((k) => k.id === "homun:eir_surge")?.name).toBe("Élan d'Eir");
    // Serveur plus ancien sans la liste : aucune compétence d'homoncule.
    const raw = JSON.parse(JSON.stringify(welcome())) as Record<string, unknown>;
    delete raw.homunSkills;
    const old = parseServerMessage(JSON.stringify(raw));
    expect(old).not.toBeNull();
    s.handle(old!, 0);
    expect(s.homunSkills).toEqual([]);
    raw.homunSkills = [{ id: 3 }];
    expect(parseServerMessage(JSON.stringify(raw))).toBeNull();
  });

  it("apprentissage : espèce, maximum, ultime (forme évoluée et intimité), prérequis, points", () => {
    expect(homunLearnBlock(homun(), HANDS)).toBeNull();
    expect(homunLearnBlock(homun(), MOON)).toBe("Autre espèce");
    expect(homunLearnBlock(homun({ skills: { eir_hands: 5 } }), HANDS)).toBe("Maximum");
    expect(homunLearnBlock(homun({ skills: { eir_hands: 1 } }), SURGE)).toMatch(/Forme évoluée/);
    const ready = homun({ evolved: true, intimacy: HOMUNCULUS.evolveIntimacy });
    expect(homunLearnBlock(ready, SURGE)).toBe("Prérequis");
    expect(homunLearnBlock({ ...ready, skills: { eir_hands: 1 } }, SURGE)).toBeNull();
    expect(homunLearnBlock(homun({ skillPoints: 0 }), HANDS)).toBe("Aucun point");
  });

  it("évolution : intimité puis Pierre d'éveil", () => {
    const stone = item("s", { def: HOMUNCULUS.evolveItem });
    expect(homunEvolveBlock(homun(), [stone])).toMatch(/Intimité/);
    const close = homun({ intimacy: HOMUNCULUS.evolveIntimacy });
    expect(homunEvolveBlock(close, [])).toMatch(/Pierre d'éveil/);
    expect(homunEvolveBlock(close, [stone])).toBeNull();
    expect(homunEvolveBlock({ ...close, evolved: true }, [stone])).toBe("Déjà évolué");
    expect(homunEvolveBlock({ ...close, dead: true }, [stone])).toBe("Mort");
  });

  it("modèle : par espèce et par forme, forme simple tant qu'il manque", () => {
    expect(entityModelFor({ kind: "companion", homun: { species: "glod", evolved: true } })).toBeNull();
    HOMUN_MANIFEST.glod_evolved = { file: "homunculi/surtling.glb", height: 0.7, turn: 0, walkSpeed: 0.7 };
    expect(entityModelFor({ kind: "companion", homun: { species: "glod", evolved: true } })?.file).toBe("homunculi/surtling.glb");
    expect(entityModelFor({ kind: "companion", homun: { species: "glod", evolved: false } })).toBeNull();
    delete HOMUN_MANIFEST.glod_evolved;
    expect(entityModelFor({ kind: "player", job: "alchemist" })?.file).toBe("characters/merchant.glb");
  });
});
