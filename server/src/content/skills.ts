/**
 * Compétences : par rôle, 2 de tronc commun (`build: null`) et 4 par build, débloquées par niveau.
 *
 * Un seul niveau débloque les compétences de tous les builds ; le personnage n'utilise que celles de
 * son build actif et du tronc commun de son rôle. Ajouter une compétence = ajouter une entrée ici.
 * Liste validée par le propriétaire le 16/12/2026 (lot « deux builds par classe »).
 */

import { BUILD_ROLE, type Build, type SkillId, type SkillInfo, type StatName } from "../../../shared/protocol.ts";

/** Coefficients par statistique : `base + Σ stat × coefficient`. */
export type Scale = Partial<Record<StatName, number>>;

export type SkillEffect =
  /**
   * Dégâts immédiats, réduits par la défense de la cible. `holy` : dégâts sacrés (texte seulement).
   * `lifesteal` : le lanceur récupère `pct` % des dégâts infligés, et avec `radius`, les autres joueurs
   * vivants à `radius` tuiles du lanceur aussi.
   */
  | { kind: "damage"; base: number; scale: Scale; holy?: boolean; lifesteal?: { pct: number; radius?: number } }
  /** Dégâts sur la durée : le total est réparti sur les intervalles de `durationMs`, chacun réduit par la défense. */
  | { kind: "dot"; base: number; scale: Scale; durationMs: number }
  /** Affaiblissement : la statistique du monstre baisse de `pct` % pendant `durationMs`. */
  | { kind: "debuff"; stat: "attack" | "defense"; pct: number; durationMs: number }
  /** Soin immédiat. */
  | { kind: "heal"; base: number; scale: Scale }
  /** Soin sur la durée : le total est réparti sur les intervalles de `durationMs`. */
  | { kind: "hot"; base: number; scale: Scale; durationMs: number }
  /** Renfort temporaire d'une statistique. */
  | { kind: "buff"; stat: StatName; base: number; scale: Scale; durationMs: number };

export interface SkillDef extends SkillInfo {
  effects: SkillEffect[];
}

/** Définition sans description ni rôle : la description est générée, le rôle vient du build. */
type SkillSource = Omit<SkillDef, "description" | "role" | "build"> & { build: Build | null; role?: SkillInfo["role"] };

const GUARDIAN = "guardian" as const;
const STRIKER = "striker" as const;
const SUPPORT = "support" as const;

const SKILL_SOURCES: SkillSource[] = [
  // ===== Gardien : mêlée résistante =========================================
  // --- Tronc commun ---
  {
    id: "shield_bash",
    name: "Coup de bouclier",
    role: GUARDIAN,
    build: null,
    unlockLevel: 1,
    range: 1.6,
    cooldownMs: 1000,
    target: "enemy",
    effects: [{ kind: "damage", base: 9, scale: { attack: 1.25 } }],
  },
  {
    id: "ember_vow",
    name: "Serment de braise",
    role: GUARDIAN,
    build: null,
    unlockLevel: 4,
    range: 0,
    cooldownMs: 25_000,
    target: "self",
    effects: [{ kind: "heal", base: 30, scale: { heal: 3 } }],
  },
  // --- Rempart : tank pur ---
  {
    id: "oak_wall",
    name: "Rempart de chêne",
    build: "bulwark",
    unlockLevel: 1,
    range: 0,
    cooldownMs: 20_000,
    target: "self",
    effects: [{ kind: "buff", stat: "defense", base: 6, scale: { defense: 0.3 }, durationMs: 10_000 }],
  },
  {
    id: "yggdrasil_bark",
    name: "Écorce d'Yggdrasil",
    build: "bulwark",
    unlockLevel: 8,
    range: 0,
    cooldownMs: 18_000,
    target: "self",
    effects: [{ kind: "hot", base: 40, scale: { heal: 4, defense: 1 }, durationMs: 8000 }],
  },
  {
    id: "stunning_blow",
    name: "Heurt assourdissant",
    build: "bulwark",
    unlockLevel: 14,
    range: 1.6,
    cooldownMs: 8000,
    target: "enemy",
    effects: [
      { kind: "damage", base: 14, scale: { attack: 1.6 } },
      { kind: "debuff", stat: "attack", pct: 30, durationMs: 6000 },
    ],
  },
  {
    id: "heimdall_watch",
    name: "Veille de Heimdall",
    build: "bulwark",
    unlockLevel: 22,
    range: 0,
    cooldownMs: 30_000,
    target: "self",
    effects: [{ kind: "buff", stat: "maxHp", base: 40, scale: { defense: 3 }, durationMs: 12_000 }],
  },
  // --- Fils du tonnerre : tank de zone ---
  {
    id: "thunder_hammer",
    name: "Marteau tonnant",
    build: "thunder",
    unlockLevel: 1,
    range: 1.6,
    cooldownMs: 6000,
    target: "enemy",
    effects: [{ kind: "damage", base: 18, scale: { attack: 2.2, power: 0.4 } }],
  },
  {
    id: "mjolnir_wave",
    name: "Onde de Mjöllnir",
    build: "thunder",
    unlockLevel: 8,
    range: 2.5,
    cooldownMs: 7000,
    target: "enemy",
    area: { radius: 2.5, center: "self" },
    effects: [{ kind: "damage", base: 10, scale: { attack: 0.9, power: 0.5 }, lifesteal: { pct: 25 } }],
  },
  {
    id: "storm_sky",
    name: "Ciel d'orage",
    build: "thunder",
    unlockLevel: 14,
    range: 4,
    cooldownMs: 10_000,
    target: "enemy",
    effects: [{ kind: "dot", base: 16, scale: { attack: 1.2, power: 1.2 }, durationMs: 6000 }],
  },
  {
    id: "asgard_wrath",
    name: "Colère de l'Ásgard",
    build: "thunder",
    unlockLevel: 22,
    range: 3,
    cooldownMs: 15_000,
    target: "enemy",
    area: { radius: 3, center: "self" },
    effects: [
      { kind: "damage", base: 16, scale: { attack: 1.1, power: 0.7 }, lifesteal: { pct: 15 } },
      { kind: "debuff", stat: "defense", pct: 25, durationMs: 8000 },
    ],
  },

  // ===== Attaquant : distance ================================================
  // --- Tronc commun ---
  {
    id: "ash_arrow",
    name: "Flèche de frêne",
    role: STRIKER,
    build: null,
    unlockLevel: 1,
    range: 6,
    cooldownMs: 1000,
    target: "enemy",
    effects: [{ kind: "damage", base: 6, scale: { attack: 0.6, power: 0.6 } }],
  },
  {
    id: "frost_volley",
    name: "Salve de givre",
    role: STRIKER,
    build: null,
    unlockLevel: 4,
    range: 6,
    cooldownMs: 5000,
    target: "enemy",
    effects: [{ kind: "damage", base: 10, scale: { attack: 1, power: 1 } }],
  },
  // --- Chasseur d'Ullr : arc, attaque physique ---
  {
    id: "ullr_shot",
    name: "Tir d'Ullr",
    build: "hunter",
    unlockLevel: 1,
    range: 6,
    cooldownMs: 4000,
    target: "enemy",
    effects: [{ kind: "damage", base: 8, scale: { attack: 1.3 } }],
  },
  {
    id: "raven_eye",
    name: "Œil du corbeau",
    build: "hunter",
    unlockLevel: 8,
    range: 0,
    cooldownMs: 20_000,
    target: "self",
    effects: [{ kind: "buff", stat: "attack", base: 6, scale: { attack: 0.3 }, durationMs: 10_000 }],
  },
  {
    id: "barbed_arrow",
    name: "Flèche barbelée",
    build: "hunter",
    unlockLevel: 14,
    range: 6,
    cooldownMs: 9000,
    target: "enemy",
    effects: [
      { kind: "damage", base: 8, scale: { attack: 0.8 } },
      { kind: "dot", base: 15, scale: { attack: 1.5 }, durationMs: 6000 },
    ],
  },
  {
    id: "mist_piercer",
    name: "Trait perce-brume",
    build: "hunter",
    unlockLevel: 22,
    range: 7,
    cooldownMs: 8000,
    target: "enemy",
    effects: [{ kind: "damage", base: 20, scale: { attack: 2.3 } }],
  },
  // --- Runiste : runes, puissance ---
  {
    id: "kenaz_rune",
    name: "Rune ardente",
    build: "runecaster",
    unlockLevel: 1,
    range: 6,
    cooldownMs: 4000,
    target: "enemy",
    effects: [{ kind: "damage", base: 8, scale: { power: 1.3 } }],
  },
  {
    id: "isa_rune",
    name: "Rune de glace",
    build: "runecaster",
    unlockLevel: 8,
    range: 6,
    cooldownMs: 9000,
    target: "enemy",
    effects: [
      { kind: "damage", base: 12, scale: { power: 1.4 } },
      { kind: "debuff", stat: "defense", pct: 25, durationMs: 8000 },
    ],
  },
  {
    id: "muspell_blaze",
    name: "Brasier de Muspell",
    build: "runecaster",
    unlockLevel: 14,
    range: 6,
    cooldownMs: 12_000,
    target: "enemy",
    area: { radius: 1.2, center: "target" },
    effects: [
      { kind: "damage", base: 8, scale: { power: 0.8 } },
      { kind: "dot", base: 15, scale: { power: 1.5 }, durationMs: 6000 },
    ],
  },
  {
    id: "rune_storm",
    name: "Tempête de runes",
    build: "runecaster",
    unlockLevel: 22,
    range: 6,
    cooldownMs: 15_000,
    target: "enemy",
    area: { radius: 1.5, center: "target" },
    effects: [{ kind: "damage", base: 26, scale: { power: 2.6 } }],
  },

  // ===== Soutien : soins et renforts =========================================
  // --- Tronc commun ---
  {
    id: "seidr_spark",
    name: "Étincelle de seiðr",
    role: SUPPORT,
    build: null,
    unlockLevel: 1,
    range: 5,
    cooldownMs: 1000,
    target: "enemy",
    effects: [{ kind: "damage", base: 5, scale: { power: 1 } }],
  },
  {
    id: "eir_breath",
    name: "Souffle d'Eir",
    role: SUPPORT,
    build: null,
    unlockLevel: 4,
    range: 5,
    cooldownMs: 4000,
    target: "ally",
    effects: [{ kind: "heal", base: 12, scale: { heal: 1.5 } }],
  },
  // --- Völva : soins et chants de groupe ---
  {
    id: "eir_blessing",
    name: "Bénédiction d'Eir",
    build: "volva",
    unlockLevel: 1,
    range: 5,
    cooldownMs: 8000,
    target: "ally",
    effects: [{ kind: "hot", base: 20, scale: { heal: 2.5 }, durationMs: 8000 }],
  },
  {
    id: "battle_chant",
    name: "Chant de bataille",
    build: "volva",
    unlockLevel: 8,
    range: 0,
    cooldownMs: 25_000,
    target: "self",
    area: { radius: 5, center: "self" },
    effects: [{ kind: "buff", stat: "attack", base: 4, scale: { heal: 0.4 }, durationMs: 15_000 }],
  },
  {
    id: "urd_spring",
    name: "Source d'Urd",
    build: "volva",
    unlockLevel: 14,
    range: 5,
    cooldownMs: 12_000,
    target: "ally",
    area: { radius: 3, center: "target" },
    effects: [{ kind: "heal", base: 15, scale: { heal: 1.8 } }],
  },
  {
    id: "bragi_hymn",
    name: "Hymne de Bragi",
    build: "volva",
    unlockLevel: 22,
    range: 0,
    cooldownMs: 25_000,
    target: "self",
    area: { radius: 5, center: "self" },
    effects: [{ kind: "hot", base: 30, scale: { heal: 3 }, durationMs: 10_000 }],
  },
  // --- Valkyrie : mêlée, arme et bouclier, se renforce ---
  {
    id: "skogul_strike",
    name: "Frappe de Skögul",
    build: "valkyrie",
    unlockLevel: 1,
    range: 1.6,
    cooldownMs: 1000,
    target: "enemy",
    effects: [{ kind: "damage", base: 7, scale: { attack: 1.1, heal: 0.3 } }],
  },
  {
    id: "freyja_oath",
    name: "Serment de Freyja",
    build: "valkyrie",
    unlockLevel: 8,
    range: 0,
    cooldownMs: 20_000,
    target: "self",
    effects: [{ kind: "buff", stat: "attack", base: 5, scale: { heal: 0.5 }, durationMs: 12_000 }],
  },
  {
    id: "hildr_aegis",
    name: "Égide de Hildr",
    build: "valkyrie",
    unlockLevel: 14,
    range: 0,
    cooldownMs: 22_000,
    target: "self",
    effects: [
      { kind: "buff", stat: "defense", base: 5, scale: { heal: 0.4 }, durationMs: 10_000 },
      { kind: "hot", base: 20, scale: { heal: 2 }, durationMs: 10_000 },
    ],
  },
  {
    id: "baldr_light",
    name: "Lumière de Baldr",
    build: "valkyrie",
    unlockLevel: 22,
    range: 4,
    cooldownMs: 12_000,
    target: "enemy",
    area: { radius: 2.5, center: "target" },
    effects: [{ kind: "damage", base: 15, scale: { heal: 2.2 }, holy: true, lifesteal: { pct: 30, radius: 5 } }],
  },
];

// ---------------------------------------------------------------------------
// Descriptions
// ---------------------------------------------------------------------------

const STAT_OF: Record<StatName, string> = {
  maxHp: "des PV max",
  attack: "de l'attaque",
  defense: "de la défense",
  power: "de la puissance",
  heal: "du soin",
};
const STAT_NAME: Record<StatName, string> = {
  maxHp: "les PV max",
  attack: "l'attaque",
  defense: "la défense",
  power: "la puissance",
  heal: "le soin",
};

/** Pourcentage lisible : 1.25 → « 125 % ». */
function pct(ratio: number): string {
  return `${Math.round(ratio * 100)} %`;
}

/** « base + x % de l'attaque + y % de la puissance », en omettant les termes nuls. */
function formula(base: number, scale: Scale): string {
  const order: StatName[] = ["attack", "power", "heal", "defense", "maxHp"];
  const parts = [String(base), ...order.filter((s) => (scale[s] ?? 0) > 0).map((s) => `${pct(scale[s]!)} ${STAT_OF[s]}`)];
  return parts.join(" + ");
}

function seconds(ms: number): string {
  return `${String(ms / 1000).replace(".", ",")} s`;
}

function radius(r: number): string {
  return String(r).replace(".", ",");
}

/** Texte d'aide d'une compétence, effets chiffrés compris (`SkillInfo.description`). */
export function describeSkill(s: Pick<SkillDef, "target" | "area" | "effects">): string {
  const area = s.area;
  const zoneEnemies = area
    ? `tous les monstres à ${radius(area.radius)} tuiles ${area.center === "self" ? "autour de vous" : "autour de la cible"}`
    : "la cible";
  const allies = area
    ? `tous les joueurs à ${radius(area.radius)} tuiles ${area.center === "self" ? "autour de vous" : "autour de l'allié visé"}`
    : s.target === "self"
      ? "vous"
      : "un allié ou vous-même";
  const sentences = s.effects.map((e) => {
    switch (e.kind) {
      case "damage": {
        const kind = e.holy ? "dégâts sacrés" : "dégâts";
        let txt = `Inflige ${formula(e.base, e.scale)} en ${kind} à ${zoneEnemies}, réduits par la défense.`;
        if (e.lifesteal) {
          const who = e.lifesteal.radius ? `vous et les joueurs à ${radius(e.lifesteal.radius)} tuiles de vous` : "vous";
          txt += ` ${e.lifesteal.pct} % des dégâts infligés soignent ${who}.`;
        }
        return txt;
      }
      case "dot":
        return `Inflige ${formula(e.base, e.scale)} en dégâts sur ${seconds(e.durationMs)} à ${zoneEnemies}.`;
      case "debuff":
        return `Réduit ${STAT_NAME[e.stat]} de ${area ? "ces monstres" : "la cible"} de ${e.pct} % pendant ${seconds(e.durationMs)}.`;
      case "heal":
        return `Rend ${formula(e.base, e.scale)} PV à ${allies}.`;
      case "hot":
        return `Rend ${formula(e.base, e.scale)} PV sur ${seconds(e.durationMs)} à ${allies}.`;
      case "buff":
        return `Augmente ${STAT_NAME[e.stat]} de ${allies} de ${formula(e.base, e.scale)} pendant ${seconds(e.durationMs)}.`;
    }
  });
  return sentences.join(" ");
}

export const SKILLS: SkillDef[] = SKILL_SOURCES.map((s) => {
  const role = s.build ? BUILD_ROLE[s.build] : s.role!;
  const def: SkillDef = {
    id: s.id,
    name: s.name,
    role,
    build: s.build,
    unlockLevel: s.unlockLevel,
    range: s.range,
    cooldownMs: s.cooldownMs,
    target: s.target,
    description: "",
    effects: s.effects,
  };
  if (s.area) def.area = s.area;
  def.description = describeSkill(def);
  return def;
});

export const SKILLS_BY_ID: ReadonlyMap<SkillId, SkillDef> = new Map(SKILLS.map((s) => [s.id, s]));

/** Vrai si la compétence est utilisable par ce build (la sienne ou le tronc commun de son rôle). */
export function skillUsableBy(skill: SkillInfo, build: Build): boolean {
  return skill.build === null ? skill.role === BUILD_ROLE[build] : skill.build === build;
}

/** Informations publiques des compétences (envoyées dans `welcome`). */
export function skillInfos(): SkillInfo[] {
  return SKILLS.map(({ effects: _effects, ...info }) => info);
}

/** Compétences d'un build, dans l'ordre par défaut de l'auto-combat (niveau de déblocage décroissant). */
export function defaultSkillOrder(build: Build): SkillId[] {
  return SKILLS.filter((s) => skillUsableBy(s, build))
    .sort((a, b) => b.unlockLevel - a.unlockLevel)
    .map((s) => s.id);
}
