import { describe, expect, it } from "vitest";
import { BASE_CLASSES, JOBS } from "../../shared/protocol";
import { BASE_CLASS_ORDER, CLASS_EVOLUTIONS, JOB_HINTS, JOB_LABELS, jobTitle } from "../src/game/labels";
import { jobChoice } from "../src/ui/character";
import { missingRequirements } from "../src/ui/skill-tree";
import { selfState, SKILLS } from "./helpers";

describe("métiers (contrat 2.11)", () => {
  it("libellés et résumés pour les 15 classes, 5 classes de départ à 2 évolutions (marchand retiré, 2.16)", () => {
    for (const j of JOBS) expect(JOB_LABELS[j] && JOB_HINTS[j]).toBeTruthy();
    expect([...BASE_CLASS_ORDER].sort()).toEqual([...BASE_CLASSES].sort());
    expect(Object.values(CLASS_EVOLUTIONS).flat()).toHaveLength(10);
    expect(jobTitle("bulwark")).toBe("Rempart (Gardien)");
    expect(jobTitle("guardian")).toBe("Gardien");
  });

  it("choix de classe : active, jouable, évolution au métier 41, verrouillée", () => {
    const me = selfState({ job: "guardian", jobs: { guardian: 40, archer: 3 } });
    expect(jobChoice(me, "guardian", "guardian")).toBe("active");
    expect(jobChoice(me, "mage", "mage")).toBe("playable");
    expect(jobChoice(me, "bulwark", "guardian")).toBe("locked");
    expect(jobChoice({ ...me, jobs: { guardian: 41 } }, "bulwark", "guardian")).toBe("evolve");
    expect(jobChoice({ ...me, jobs: { guardian: 41, bulwark: 2 } }, "bulwark", "guardian")).toBe("playable");
  });

  it("prérequis manquants d'une compétence", () => {
    const skill = { ...SKILLS[2]!, requires: [{ skill: "bash", level: 3 }] };
    expect(missingRequirements(skill, selfState(), SKILLS)).toEqual(["Coup de bouclier 3"]);
    const ok = selfState({ skills: { base: { levels: { bash: 3 }, points: 0 }, evolution: null } });
    expect(missingRequirements(skill, ok, SKILLS)).toEqual([]);
  });
});
