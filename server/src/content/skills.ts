/**
 * Compétences : par rôle, 2 de tronc commun (`build: null`) et 4 par build, débloquées par niveau.
 *
 * Un seul niveau débloque les compétences de tous les builds ; le personnage n'utilise que celles de
 * son build actif et du tronc commun de son rôle. Ajouter une compétence = ajouter une entrée ici.
 * Liste validée par le propriétaire le 16/12/2026 (lot « deux builds par classe »).
 */

import { BUILD_ROLE, type Build, type SkillId, type SkillInfo, type StatKey } from "../../../shared/protocol.ts";

/**
 * Type de dégâts : `physical` (ATK, réduits par DEF, peuvent rater), `magic` (MATK, réduits par MDEF,
 * touchent toujours). `auto` (attaques normales communes à un rôle, en attendant le lot métiers) :
 * magique si la MATK moyenne du lanceur dépasse son ATK, sinon physique.
 */
export type DamageType = "physical" | "magic" | "auto";

export type SkillEffect =
  /**
   * Dégâts immédiats : `pct` % de l'ATK (physique) ou d'un jet de MATK (magique), comme les ratios de
   * Ragnarok. `holy` : dégâts sacrés (texte seulement). `lifesteal` : le lanceur récupère `pct` % des
   * dégâts infligés, et avec `radius`, les autres joueurs vivants à `radius` tuiles du lanceur aussi.
   */
  | { kind: "damage"; type: DamageType; pct: number; holy?: boolean; lifesteal?: { pct: number; radius?: number } }
  /** Dégâts sur la durée : `pct` % au total, répartis sur les intervalles de `durationMs`, chacun réduit par la défense. */
  | { kind: "dot"; type: DamageType; pct: number; durationMs: number }
  /** Affaiblissement : la statistique du monstre baisse de `pct` % pendant `durationMs`. */
  | { kind: "debuff"; stat: "attack" | "defense"; pct: number; durationMs: number }
  /** Soin immédiat, formule de Ragnarok : `floor((niveau + INT) / 8) × factor`. */
  | { kind: "heal"; factor: number }
  /** Soin sur la durée : même formule au total, réparti sur les intervalles de `durationMs`. */
  | { kind: "hot"; factor: number; durationMs: number }
  /** Renfort temporaire d'un attribut ou d'une stat dérivée. */
  | { kind: "buff"; stat: StatKey; amount: number; durationMs: number };

export interface SkillDef extends SkillInfo {
  effects: SkillEffect[];
}

/** Définition sans description ni rôle : la description est générée, le rôle vient du build. */
type SkillSource = Omit<SkillDef, "description" | "role" | "build" | "castMs"> & {
  build: Build | null;
  role?: SkillInfo["role"];
  castMs?: number;
};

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
    basic: true,
    target: "enemy",
    effects: [{ kind: "damage", type: "physical", pct: 100 }],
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
    effects: [{ kind: "heal", factor: 27 }],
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
    effects: [{ kind: "buff", stat: "def", amount: 10, durationMs: 10_000 }],
  },
  {
    id: "yggdrasil_bark",
    name: "Écorce d'Yggdrasil",
    build: "bulwark",
    unlockLevel: 8,
    range: 0,
    cooldownMs: 18_000,
    target: "self",
    effects: [{ kind: "hot", factor: 36, durationMs: 8000 }],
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
      { kind: "damage", type: "physical", pct: 160 },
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
    effects: [{ kind: "buff", stat: "maxHpPct", amount: 20, durationMs: 12_000 }],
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
    effects: [{ kind: "damage", type: "physical", pct: 260 }],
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
    effects: [{ kind: "damage", type: "physical", pct: 140, lifesteal: { pct: 25 } }],
  },
  {
    id: "storm_sky",
    name: "Ciel d'orage",
    build: "thunder",
    unlockLevel: 14,
    range: 4,
    cooldownMs: 10_000,
    castMs: 1500,
    target: "enemy",
    effects: [{ kind: "dot", type: "magic", pct: 240, durationMs: 6000 }],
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
      { kind: "damage", type: "physical", pct: 180, lifesteal: { pct: 15 } },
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
    basic: true,
    target: "enemy",
    effects: [{ kind: "damage", type: "auto", pct: 100 }],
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
    effects: [{ kind: "damage", type: "physical", pct: 200 }],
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
    effects: [{ kind: "damage", type: "physical", pct: 130 }],
  },
  {
    id: "raven_eye",
    name: "Œil du corbeau",
    build: "hunter",
    unlockLevel: 8,
    range: 0,
    cooldownMs: 20_000,
    target: "self",
    effects: [{ kind: "buff", stat: "atkPct", amount: 15, durationMs: 10_000 }],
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
      { kind: "damage", type: "physical", pct: 80 },
      { kind: "dot", type: "physical", pct: 150, durationMs: 6000 },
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
    effects: [{ kind: "damage", type: "physical", pct: 230 }],
  },
  // --- Runiste : runes, puissance ---
  {
    id: "kenaz_rune",
    name: "Rune ardente",
    build: "runecaster",
    unlockLevel: 1,
    range: 6,
    cooldownMs: 4000,
    castMs: 1000,
    target: "enemy",
    effects: [{ kind: "damage", type: "magic", pct: 130 }],
  },
  {
    id: "isa_rune",
    name: "Rune de glace",
    build: "runecaster",
    unlockLevel: 8,
    range: 6,
    cooldownMs: 9000,
    castMs: 1500,
    target: "enemy",
    effects: [
      { kind: "damage", type: "magic", pct: 140 },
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
    castMs: 2000,
    target: "enemy",
    area: { radius: 1.2, center: "target" },
    effects: [
      { kind: "damage", type: "magic", pct: 80 },
      { kind: "dot", type: "magic", pct: 150, durationMs: 6000 },
    ],
  },
  {
    id: "rune_storm",
    name: "Tempête de runes",
    build: "runecaster",
    unlockLevel: 22,
    range: 6,
    cooldownMs: 15_000,
    castMs: 3000,
    target: "enemy",
    area: { radius: 1.5, center: "target" },
    effects: [{ kind: "damage", type: "magic", pct: 260 }],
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
    basic: true,
    target: "enemy",
    effects: [{ kind: "damage", type: "auto", pct: 100 }],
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
    effects: [{ kind: "heal", factor: 13 }],
  },
  // --- Völva : soins et chants de groupe ---
  {
    id: "eir_blessing",
    name: "Bénédiction d'Eir",
    build: "volva",
    unlockLevel: 1,
    range: 5,
    cooldownMs: 8000,
    castMs: 1000,
    target: "ally",
    effects: [{ kind: "hot", factor: 22, durationMs: 8000 }],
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
    effects: [{ kind: "buff", stat: "atkPct", amount: 10, durationMs: 15_000 }],
  },
  {
    id: "urd_spring",
    name: "Source d'Urd",
    build: "volva",
    unlockLevel: 14,
    range: 5,
    cooldownMs: 12_000,
    castMs: 1500,
    target: "ally",
    area: { radius: 3, center: "target" },
    effects: [{ kind: "heal", factor: 16 }],
  },
  {
    id: "bragi_hymn",
    name: "Hymne de Bragi",
    build: "volva",
    unlockLevel: 22,
    range: 0,
    cooldownMs: 25_000,
    castMs: 2000,
    target: "self",
    area: { radius: 5, center: "self" },
    effects: [{ kind: "hot", factor: 27, durationMs: 10_000 }],
  },
  // --- Valkyrie : mêlée, arme et bouclier, se renforce ---
  {
    id: "skogul_strike",
    name: "Frappe de Skögul",
    build: "valkyrie",
    unlockLevel: 1,
    range: 1.6,
    cooldownMs: 1000,
    basic: true,
    target: "enemy",
    effects: [{ kind: "damage", type: "auto", pct: 100 }],
  },
  {
    id: "freyja_oath",
    name: "Serment de Freyja",
    build: "valkyrie",
    unlockLevel: 8,
    range: 0,
    cooldownMs: 20_000,
    target: "self",
    effects: [{ kind: "buff", stat: "atkPct", amount: 15, durationMs: 12_000 }],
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
      { kind: "buff", stat: "def", amount: 10, durationMs: 10_000 },
      { kind: "hot", factor: 18, durationMs: 10_000 },
    ],
  },
  {
    id: "baldr_light",
    name: "Lumière de Baldr",
    build: "valkyrie",
    unlockLevel: 22,
    range: 4,
    cooldownMs: 12_000,
    castMs: 2000,
    target: "enemy",
    area: { radius: 2.5, center: "target" },
    effects: [{ kind: "damage", type: "magic", pct: 220, holy: true, lifesteal: { pct: 30, radius: 5 } }],
  },
];

// ---------------------------------------------------------------------------
// Descriptions
// ---------------------------------------------------------------------------

/** Nom d'une stat renforcée, dans « Augmente … de ». */
const STAT_LABEL: Record<StatKey, string> = {
  str: "la FOR",
  agi: "l'AGI",
  vit: "la VIT",
  int: "l'INT",
  dex: "la DEX",
  luk: "la CHA",
  maxHp: "les PV max",
  maxHpPct: "les PV max",
  atk: "l'ATK",
  atkPct: "l'ATK",
  matk: "la MATK",
  matkPct: "la MATK",
  def: "la DEF",
  mdef: "la MDEF",
  defSoft: "la DEF douce",
  mdefSoft: "la MDEF douce",
  hit: "le HIT",
  flee: "la FLEE",
  perfectDodge: "l'esquive parfaite",
  crit: "le critique",
  aspd: "l'ASPD",
  aspdPct: "l'ASPD",
  castPct: "la vitesse d'incantation",
  healPct: "les soins",
};

const DEBUFF_LABEL = { attack: "l'attaque", defense: "la défense" } as const;

/** Montant d'un renfort : « 15 % » pour les stats en pourcentage, sinon « 10 ». */
function buffAmount(stat: StatKey, amount: number): string {
  return stat.endsWith("Pct") || stat === "def" || stat === "mdef" ? `${amount} %` : String(amount);
}

function ratio(type: DamageType, pct: number): string {
  const of = type === "physical" ? "de l'ATK" : type === "magic" ? "de la MATK" : "de l'ATK ou de la MATK (la plus forte)";
  return `${pct} % ${of}`;
}

function seconds(ms: number): string {
  return `${String(ms / 1000).replace(".", ",")} s`;
}

function radius(r: number): string {
  return String(r).replace(".", ",");
}

/** Texte d'aide d'une compétence, effets chiffrés compris (`SkillInfo.description`). */
export function describeSkill(s: Pick<SkillDef, "target" | "area" | "effects" | "castMs" | "basic">): string {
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
        const kind = e.holy ? "dégâts sacrés" : e.type === "magic" ? "dégâts magiques" : e.type === "physical" ? "dégâts physiques" : "dégâts";
        const def = e.type === "magic" ? "la MDEF" : e.type === "physical" ? "la DEF" : "la défense";
        let txt = `Inflige ${ratio(e.type, e.pct)} en ${kind} à ${zoneEnemies}, réduits par ${def}.`;
        if (e.lifesteal) {
          const who = e.lifesteal.radius ? `vous et les joueurs à ${radius(e.lifesteal.radius)} tuiles de vous` : "vous";
          txt += ` ${e.lifesteal.pct} % des dégâts infligés soignent ${who}.`;
        }
        return txt;
      }
      case "dot":
        return `Inflige ${ratio(e.type, e.pct)} en dégâts sur ${seconds(e.durationMs)} à ${zoneEnemies}.`;
      case "debuff":
        return `Réduit ${DEBUFF_LABEL[e.stat]} de ${area ? "ces monstres" : "la cible"} de ${e.pct} % pendant ${seconds(e.durationMs)}.`;
      case "heal":
        return `Rend (niveau + INT) / 8 × ${e.factor} PV à ${allies}.`;
      case "hot":
        return `Rend (niveau + INT) / 8 × ${e.factor} PV sur ${seconds(e.durationMs)} à ${allies}.`;
      case "buff":
        return `Augmente ${STAT_LABEL[e.stat]} de ${allies} de ${buffAmount(e.stat, e.amount)} pendant ${seconds(e.durationMs)}.`;
    }
  });
  if (s.basic) sentences.unshift("Attaque normale, au rythme de l'ASPD.");
  if (s.castMs > 0) sentences.push(`Incantation : ${seconds(s.castMs)}, réduite par la DEX.`);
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
    castMs: s.castMs ?? 0,
    target: s.target,
    description: "",
    effects: s.effects,
  };
  if (s.area) def.area = s.area;
  if (s.basic) def.basic = true;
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
