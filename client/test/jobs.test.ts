import { describe, expect, it } from "vitest";
import { BASE_CLASSES, JOBS } from "../../shared/protocol";
import { BASE_CLASS_ORDER, CLASS_EVOLUTIONS, JOB_HINTS, JOB_LABELS, jobTitle } from "../src/game/labels";
import { evolutionState } from "../src/ui/character";
import { missingRequirements } from "../src/ui/skill-tree";
import { selfState, SKILLS } from "./helpers";

describe("métiers (contrat 2.11)", () => {
  it("libellés et résumés pour les 18 classes, 6 classes de départ à 2 évolutions", () => {
    for (const j of JOBS) expect(JOB_LABELS[j] && JOB_HINTS[j]).toBeTruthy();
    expect([...BASE_CLASS_ORDER].sort()).toEqual([...BASE_CLASSES].sort());
    expect(Object.values(CLASS_EVOLUTIONS).flat()).toHaveLength(12);
    expect(jobTitle("bulwark")).toBe("Rempart (Gardien)");
    expect(jobTitle("guardian")).toBe("Gardien");
  });

  it("évolution (2.20, définitive) : au métier 41 et au niveau 20, plus rien une fois évolué", () => {
    const me = selfState({ job: "guardian", level: 20, jobs: { guardian: 40 } });
    expect(evolutionState(me)).toBe("locked");
    expect(evolutionState({ ...me, jobs: { guardian: 41 } })).toBe("ready");
    expect(evolutionState({ ...me, level: 19, jobs: { guardian: 41 } })).toBe("locked");
    expect(evolutionState({ ...me, job: "bulwark", jobs: { guardian: 41, bulwark: 2 } })).toBe("none");
  });

  it("prérequis manquants d'une compétence", () => {
    const skill = { ...SKILLS[2]!, requires: [{ skill: "bash", level: 3 }] };
    expect(missingRequirements(skill, selfState(), SKILLS)).toEqual(["Coup de bouclier 3"]);
    const ok = selfState({ skills: { base: { levels: { bash: 3 }, points: 0 }, evolution: null } });
    expect(missingRequirements(skill, ok, SKILLS)).toEqual([]);
  });
});
