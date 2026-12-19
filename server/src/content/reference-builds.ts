/**
 * Barres types des 12 évolutions (choix de Gauthier du 18/12/2026) : le build qu'un bon joueur composerait à la main,
 * sur lequel l'équilibrage se fait (freins `JOB_TEMPO`, règle des 60 % et cible des hybrides à 70 %), à la place de
 * la barre choisie par le bot. Elles sont aussi proposées au joueur comme « build conseillé » (contrat 2.25,
 * `apply_reference_build`).
 *
 * Chaque build donne : la répartition visée des attributs (poids, comme `BOT_BUILDS`), le plan de compétences dans
 * l'ordre où le joueur les monte (prérequis appris d'abord, automatiquement), la barre d'auto-combat, la liste de
 * soutien et l'équipement du palier 3 (une arme encore trop haute est portée dès le niveau requis).
 */

import {
  ATTRIBUTE_MAX,
  ATTRIBUTES,
  AUTO_SKILL_SLOTS,
  attributeCost,
  EVOLUTION_BASE,
  SUPPORT_SKILL_SLOTS,
  type Attribute,
  type Evolution,
  type HomunSpecies,
  type ItemDefId,
  type Job,
  type ReferenceBuildInfo,
  type SkillId,
} from "../../../shared/protocol.ts";
import { learnSkill, skillLevel, unspent, type CharacterData } from "../character.ts";
import { SKILLS_BY_ID } from "./skills.ts";

/** Rôle en solo : `top` vise le haut du classement, `hybrid` environ 70 % de la meilleure, `group` sans cible solo. */
export type SoloTarget = "top" | "hybrid" | "group";

export interface ReferenceBuild {
  id: string;
  job: Evolution;
  label: string;
  solo: SoloTarget;
  attributes: Partial<Record<Attribute, number>>;
  /** Plan de compétences : [compétence, niveau visé], dans l'ordre. Arbre de départ d'abord (40 points). */
  plan: Array<[SkillId, number]>;
  skillOrder: SkillId[];
  supportOrder: SkillId[];
  gear: ItemDefId[];
  /** Espèce de l'homoncule (Alchimiste). */
  homun?: HomunSpecies;
}

const ARMOR_MELEE: ItemDefId[] = ["barrow_helm", "rime_glasses", "frostweave_mail", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "hrimheidr_necklace"];
const ARMOR_LIGHT: ItemDefId[] = ["barrow_helm", "rime_glasses", "moor_jerkin", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "raven_brooch"];
const ARMOR_BOW: ItemDefId[] = ["archer_band", "rime_glasses", "moor_jerkin", "hrimheidr_cloak", "moor_boots", "bog_gloves", "raven_brooch"];
const ARMOR_CASTER: ItemDefId[] = ["volva_diadem", "rime_glasses", "seidr_robe", "rime_scarf", "rime_boots", "will_o_charm", "frigg_rosary"];

/** Arbre du voleur pour la dague (Vargr) : Double frappe, Larcin complet, Fondu dans l'ombre pour l'Embuscade. */
const THIEF_DAGGER: Array<[SkillId, number]> = [["double_attack", 10], ["viper_bite", 8], ["hide", 1], ["fox_dodge", 10], ["pilfer", 10], ["sand_throw", 1]];
/** Arbre du marchand : chariot plein, Frappe dorée, Roue de braise, Charge du chariot. */
const MERCHANT: Array<[SkillId, number]> = [["axe_mastery", 10], ["pushcart", 10], ["ember_wheel", 1], ["gold_strike", 10], ["cart_charge", 5], ["market_shout", 1], ["cart_boost", 3]];

export const REFERENCE_BUILDS: ReferenceBuild[] = [
  {
    id: "bulwark",
    job: "bulwark",
    label: "Rempart, lance et bouclier, voie sacrée",
    solo: "hybrid",
    attributes: { vit: 3, str: 2, dex: 1 },
    plan: [
      ["shield_bash", 10], ["surt_burst", 10], ["bear_breath", 10], ["tyr_challenge", 5], ["berserkr_fury", 1], ["ember_vow", 4],
      // Ardeur de Gungnir (Spear Quicken) exige une lance à deux mains, donc pas de bouclier : hors de ce build.
      ["spear_mastery", 10], ["heimdall_watch", 7], ["sowilo_strike", 6], ["heimdall_watch", 10], ["sol_blaze", 5], ["oak_wall", 9],
    ],
    skillOrder: ["sowilo_strike", "sol_blaze", "shield_bash", "surt_burst"],
    supportOrder: ["oak_wall"],
    gear: ["rime_pike", "barrow_targe", ...ARMOR_MELEE],
  },
  {
    id: "thunder",
    job: "thunder",
    label: "Fils du tonnerre, épée à deux mains et Colère de l'Ásgard",
    solo: "top",
    attributes: { str: 3, vit: 2, dex: 1 },
    plan: [
      ["twohand_mastery", 10], ["shield_bash", 10], ["surt_burst", 3], ["berserkr_fury", 1], ["bear_breath", 10], ["ember_vow", 5],
      // Ragnarok strict (19/12/2026) : Rage de Módi à l'épée à deux mains, les attaques de lance hors de ce build.
      ["modi_rage", 10], ["thrud_counter", 5], ["asgard_wrath", 10], ["tanngrisnir_charge", 1],
    ],
    skillOrder: ["asgard_wrath", "shield_bash", "tanngrisnir_charge", "surt_burst"],
    supportOrder: ["modi_rage"],
    gear: ["barrow_greatsword", "black_iron_greatsword", ...ARMOR_MELEE],
  },
  {
    id: "hunter",
    job: "hunter",
    label: "Chasseur d'Ullr, arc et corbeau",
    solo: "top",
    attributes: { dex: 3, agi: 2, luk: 1 },
    plan: [
      ["owl_eye", 10], ["eagle_eye", 10], ["ash_arrow", 10], ["frost_volley", 5], ["skadi_focus", 5],
      ["beast_bane", 10], ["ullr_shot", 1], ["mist_piercer", 1], ["huginn_strike", 5], ["steel_talons", 10], ["shard_trap", 5], ["ember_trap", 5],
    ],
    skillOrder: ["ullr_shot", "ash_arrow", "shard_trap", "frost_volley", "mist_piercer"],
    supportOrder: ["skadi_focus"],
    gear: ["moor_greatbow", ...ARMOR_BOW],
  },
  {
    id: "skald",
    job: "skald",
    label: "Skald au luth, Trait de lyre et chant",
    solo: "hybrid",
    attributes: { dex: 3, agi: 2, int: 1 },
    plan: [
      ["owl_eye", 10], ["skadi_focus", 10], ["eagle_eye", 3], ["ash_arrow", 10], ["frost_volley", 7],
      ["lyre_lesson", 3], ["lyre_shot", 5], ["dissonance", 3], ["dusk_song", 10], ["lyre_lesson", 10], ["idunn_fruit", 9],
    ],
    skillOrder: ["lyre_shot", "dissonance"],
    supportOrder: ["dusk_song", "skadi_focus"],
    gear: ["frost_mandolin", "skald_lute", ...ARMOR_BOW],
  },
  {
    id: "runecaster",
    job: "runecaster",
    label: "Runiste seul, traits",
    solo: "top",
    attributes: { int: 3, dex: 2, vit: 2 },
    plan: [
      ["kenaz_rune", 10], ["hagalaz_rune", 10], ["thurisaz_rune", 10], ["seidr_mantle", 1], ["isa_rune", 1], ["nauthiz_rune", 4], ["ansuz_rune", 4],
      ["laguz_rune", 5], ["jord_spike", 5], ["fjorgyn_thunder", 10], ["niflheim_breath", 10], ["logi_flames", 10],
    ],
    skillOrder: ["laguz_rune", "kenaz_rune", "hagalaz_rune", "thurisaz_rune", "jord_spike"],
    supportOrder: ["seidr_mantle"],
    gear: ["cairn_staff", "barrow_targe", ...ARMOR_CASTER],
  },
  {
    id: "vitki",
    job: "vitki",
    label: "Vitki de combat, livre et Galdr spontané",
    solo: "top",
    attributes: { int: 3, vit: 3, dex: 2 },
    plan: [
      ["kenaz_rune", 10], ["hagalaz_rune", 10], ["thurisaz_rune", 10], ["seidr_mantle", 1], ["stone_gaze", 1], ["nauthiz_rune", 4], ["ansuz_rune", 4],
      ["book_mastery", 4], ["auto_galdr", 10], ["book_mastery", 10], ["muspell_land", 5], ["kari_gale", 5], ["wyrm_lore", 5], ["fire_endow", 3],
    ],
    skillOrder: [],
    supportOrder: ["muspell_land", "kari_gale", "seidr_mantle"],
    gear: ["rune_codex", "galdr_tome", "barrow_targe", ...ARMOR_CASTER],
  },
  {
    id: "volva",
    job: "volva",
    label: "Völva de combat, masse et renforts sur elle-même",
    solo: "hybrid",
    attributes: { str: 3, agi: 2, vit: 1, dex: 1 },
    plan: [
      ["eir_breath", 10], ["hermod_haste", 10], ["frigg_ward", 5], ["eir_blessing", 10], ["sif_aegis", 2], ["draugr_bane", 3],
      ["mace_mastery", 10], ["battle_chant", 5], ["mimir_water", 5], ["disir_veil", 10], ["bragi_hymn", 5], ["urd_spring", 5],
    ],
    skillOrder: ["eir_breath"],
    supportOrder: ["hermod_haste", "eir_blessing", "battle_chant", "bragi_hymn", "disir_veil"],
    gear: ["cairn_flail", "barrow_targe", ...ARMOR_MELEE],
  },
  {
    id: "valkyrie",
    job: "valkyrie",
    label: "Valkyrie, Lance de Gunnr",
    solo: "top",
    attributes: { str: 2, vit: 2, int: 1, dex: 1 },
    plan: [
      ["frigg_ward", 10], ["draugr_bane", 10], ["eir_breath", 3], ["hermod_haste", 10], ["eir_blessing", 7],
      ["valkyrie_grip", 5], ["swan_feathers", 5], ["brynhild_blow", 3], ["feather_volley", 3], ["freyja_oath", 3], ["gunnr_lance", 5],
      ["wing_dodge", 5], ["skogul_strike", 5], ["gondul_chain", 3], ["brynhild_blow", 5], ["valkyrie_grip", 6],
    ],
    skillOrder: ["gunnr_lance", "swan_feathers", "brynhild_blow"],
    supportOrder: ["freyja_oath", "hermod_haste", "eir_blessing"],
    gear: ["iron_knuckles", "troll_fists", "barrow_targe", ...ARMOR_MELEE],
  },
  {
    id: "shadowblade",
    job: "shadowblade",
    label: "Lame d'ombre au katar, Crocs de Fenrir",
    solo: "top",
    attributes: { str: 3, vit: 3, dex: 2 },
    plan: [
      ["fox_dodge", 10], ["pilfer", 5], ["hide", 2], ["viper_bite", 10], ["double_attack", 10], ["sand_throw", 1], ["stone_throw", 1], ["antidote", 1],
      ["katar_mastery", 4], ["fenrir_fangs", 10], ["cloaking", 2], ["shadow_bite", 5], ["katar_mastery", 10], ["fenrir_hunger", 1], ["cloaking", 10], ["venom_blade", 4],
    ],
    skillOrder: ["cloaking", "fenrir_fangs", "shadow_bite", "viper_bite"],
    supportOrder: [],
    gear: ["barrow_katar", "fang_katar", ...ARMOR_LIGHT],
  },
  {
    id: "vargr_a",
    job: "vargr",
    label: "Vargr pilleur, dague",
    solo: "hybrid",
    attributes: { str: 3, vit: 3, dex: 2 },
    plan: [...THIEF_DAGGER, ["quick_hands", 10], ["purse_snatch", 10], ["back_stab", 5], ["ambush", 5], ["outlaw_blade", 10]],
    skillOrder: ["hide", "ambush", "back_stab", "purse_snatch", "viper_bite"],
    supportOrder: [],
    gear: ["rime_dirk", "barrow_targe", ...ARMOR_LIGHT],
  },
  {
    id: "vargr_b",
    job: "vargr",
    label: "Vargr affaiblisseur de groupe, dague",
    solo: "group",
    attributes: { str: 3, vit: 3, dex: 2 },
    plan: [
      ["double_attack", 10], ["viper_bite", 10], ["hide", 2], ["fox_dodge", 10], ["sand_throw", 1], ["stone_throw", 1], ["antidote", 1],
      ["disarm", 5], ["armor_break", 5], ["outlaw_blade", 10], ["back_stab", 7], ["ambush", 5], ["quick_hands", 4], ["purse_snatch", 4],
    ],
    skillOrder: ["armor_break", "disarm", "hide", "ambush", "back_stab"],
    supportOrder: [],
    gear: ["rime_dirk", "barrow_targe", ...ARMOR_LIGHT],
  },
  {
    id: "smith",
    job: "smith",
    label: "Forgeron à la hache, renforts de forge",
    solo: "hybrid",
    attributes: { str: 3, vit: 2, dex: 1 },
    plan: [
      ...MERCHANT,
      ["forge_fever", 5], ["brokkr_might", 5], ["weapon_lore", 10], ["perfect_edge", 3], ["master_strike", 5], ["hilt_binding", 1], ["tempered_skin", 5], ["eitri_hammer", 5], ["ore_sense", 1],
    ],
    skillOrder: ["gold_strike", "ember_wheel", "cart_charge"],
    supportOrder: ["forge_fever", "brokkr_might", "master_strike", "perfect_edge", "market_shout"],
    gear: ["cairn_hatchet", "barrow_targe", ...ARMOR_MELEE],
  },
  {
    id: "alchemist",
    job: "alchemist",
    label: "Alchimiste, homoncule et bouture",
    solo: "hybrid",
    attributes: { str: 3, vit: 3, agi: 1 },
    plan: [
      ...MERCHANT,
      ["mokkurkalfi_call", 1], ["distill", 6], ["carnivorous_sprout", 5], ["fire_bomb", 5], ["acid_flask", 5], ["mokkurkalfi_mend", 3], ["potion_research", 5], ["protective_coat", 5], ["distill", 10],
    ],
    skillOrder: ["mokkurkalfi_call", "carnivorous_sprout", "fire_bomb", "acid_flask", "gold_strike"],
    supportOrder: ["protective_coat"],
    gear: ["cairn_hatchet", "barrow_targe", ...ARMOR_MELEE],
    homun: "hrafn",
  },
];

export const REFERENCE_BUILDS_BY_ID: ReadonlyMap<string, ReferenceBuild> = new Map(REFERENCE_BUILDS.map((b) => [b.id, b]));

/** Builds conseillés tels qu'envoyés au client (`welcome.referenceBuilds`, contrat 2.25). */
export function referenceBuildInfos(): ReferenceBuildInfo[] {
  return REFERENCE_BUILDS.map((b) => ({
    id: b.id,
    job: b.job,
    label: b.label,
    attributes: { ...b.attributes },
    plan: b.plan.map(([id, level]) => [id, level] as [SkillId, number]),
    skillOrder: [...b.skillOrder],
    supportOrder: [...b.supportOrder],
  }));
}

/** Le build conseillé vaut pour cette classe : son évolution, ou la classe de départ de celle-ci. */
export function referenceBuildFits(build: ReferenceBuild, job: Job): boolean {
  return build.job === job || EVOLUTION_BASE[build.job] === job;
}

/**
 * Dépense les points d'attributs libres selon les poids, un cran à la fois, en gardant l'attribut le plus en retard
 * sur sa part (comme le bot d'équilibrage). Renvoie le nombre de crans montés.
 */
export function allocateByWeights(data: CharacterData, weights: Partial<Record<Attribute, number>>): number {
  let raised = 0;
  for (;;) {
    let best: Attribute | null = null;
    let bestRatio = Infinity;
    for (const a of ATTRIBUTES) {
      const w = weights[a] ?? 0;
      if (w <= 0 || data.attributes[a] >= ATTRIBUTE_MAX) continue;
      const ratio = data.attributes[a] / w;
      if (ratio < bestRatio) {
        best = a;
        bestRatio = ratio;
      }
    }
    if (!best || attributeCost(data.attributes[best]) > unspent(data)) return raised;
    data.attributes[best]++;
    raised++;
  }
}

/**
 * Monte le plan, dans l'ordre, tant qu'il reste des points (prérequis manquants d'abord). S'arrête au premier
 * niveau impossible (plus de points, compétence d'un arbre pas encore ouvert). Renvoie les compétences montées.
 */
export function learnPlan(data: CharacterData, plan: ReadonlyArray<readonly [SkillId, number]>): SkillId[] {
  const learned: SkillId[] = [];
  const raise = (id: SkillId, level: number, depth = 0): boolean => {
    const skill = SKILLS_BY_ID.get(id);
    if (!skill || depth > 8) return false;
    for (const r of skill.requires) if (skillLevel(data, r.skill) < r.level && !raise(r.skill, r.level, depth + 1)) return false;
    while (skillLevel(data, id) < level) {
      if (learnSkill(data, id) !== "ok") return false;
      learned.push(id);
    }
    return true;
  };
  for (const [id, level] of plan) if (!raise(id, level)) break;
  return learned;
}

/**
 * Applique un build conseillé (contrat 2.25) : points d'attributs libres, plan de compétences avec les points libres,
 * puis barre et liste de soutien réduites à ce qui est appris. Une barre qui resterait vide garde l'ancienne.
 */
export function applyReferenceBuild(data: CharacterData, build: ReferenceBuild): void {
  allocateByWeights(data, build.attributes);
  learnPlan(data, build.plan);
  const known = (id: SkillId) => skillLevel(data, id) > 0;
  const cfg = data.autoCombat.config;
  const skillOrder = build.skillOrder.filter(known).slice(0, AUTO_SKILL_SLOTS);
  const supportOrder = build.supportOrder.filter(known).slice(0, SUPPORT_SKILL_SLOTS);
  if (skillOrder.length > 0) cfg.skillOrder = skillOrder;
  if (supportOrder.length > 0) cfg.supportOrder = supportOrder;
}
