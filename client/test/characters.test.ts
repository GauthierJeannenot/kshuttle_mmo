import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AnimCues } from "../src/game/anim-cues";
import { CHARACTER_MANIFEST, CLIPS, characterModelFor } from "../src/render/character-manifest";
import { freshCue, walkTimeScale } from "../src/render/animator";

const publicModels = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "models");

/** Lit le bloc JSON d'un fichier GLB (sans décoder les textures). */
function glbJson(path: string): { animations?: Array<{ name: string }>; skins?: unknown[] } {
  const buf = readFileSync(path);
  const length = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + length).toString("utf8"));
}

describe("modèles de personnages", () => {
  it("donne le chevalier au gardien, l'archère à l'archer, le prêtre au soutien, le mage au mage, et rien aux classes sans modèle", () => {
    expect(characterModelFor("guardian")?.file).toBe("characters/knight.glb");
    expect(characterModelFor("bulwark")?.file).toBe("characters/knight.glb");
    expect(characterModelFor("thunder")?.file).toBe("characters/knight.glb");
    expect(characterModelFor("archer")?.file).toBe("characters/archer.glb");
    expect(characterModelFor("hunter")?.file).toBe("characters/archer.glb");
    expect(characterModelFor("skald")?.file).toBe("characters/archer.glb");
    expect(characterModelFor("support")?.file).toBe("characters/priest.glb");
    expect(characterModelFor("volva")?.file).toBe("characters/priest.glb");
    expect(characterModelFor("valkyrie")?.file).toBe("characters/priest.glb");
    expect(characterModelFor("mage")?.file).toBe("characters/mage.glb");
    expect(characterModelFor("runecaster")?.file).toBe("characters/mage.glb");
    expect(characterModelFor("vitki")?.file).toBe("characters/mage.glb");
    expect(characterModelFor("thief")).toBeNull();
    expect(characterModelFor(undefined)).toBeNull();
  });

  it("chaque fichier existe, a un squelette et tous les clips attendus", () => {
    for (const spec of Object.values(CHARACTER_MANIFEST)) {
      const json = glbJson(join(publicModels, spec!.file));
      expect(json.skins?.length).toBeGreaterThan(0);
      const names = (json.animations ?? []).map((a) => a.name);
      // `Sit` est facultatif : sans lui, un personnage assis reste au repos.
      for (const [key, clip] of Object.entries(CLIPS)) if (key !== "sit") expect(names).toContain(clip);
    }
  });

  it("l'archère et le prêtre savent s'asseoir", () => {
    for (const file of ["characters/archer.glb", "characters/priest.glb"]) {
      const json = glbJson(join(publicModels, file));
      expect((json.animations ?? []).map((a) => a.name)).toContain(CLIPS.sit);
    }
  });
});

describe("indices d'animation", () => {
  it("retient la dernière attaque et le dernier coup reçu, et s'efface au changement de zone", () => {
    const cues = new AnimCues();
    cues.attack("p1", 100);
    cues.hit("p1", 150);
    cues.attack("p1", 300);
    expect(cues.get("p1")).toEqual({ attackAt: 300, hitAt: 150 });
    expect(cues.get("p2")).toBeUndefined();
    cues.clear();
    expect(cues.get("p1")).toBeUndefined();
  });

  it("ne rejoue un indice qu'une fois, et pas s'il est trop vieux", () => {
    expect(freshCue(1000, 0, 1100)).toBe(true);
    expect(freshCue(1000, 1000, 1100)).toBe(false);
    expect(freshCue(1000, 0, 2000)).toBe(false);
    expect(freshCue(0, 0, 10)).toBe(false);
  });

  it("accélère la marche avec la vitesse, dans des bornes", () => {
    expect(walkTimeScale(0, 0.65)).toBe(0.6);
    expect(walkTimeScale(1.3, 0.65)).toBe(2);
    expect(walkTimeScale(40, 0.65)).toBe(4);
  });
});
