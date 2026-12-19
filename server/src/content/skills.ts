/**
 * Compétences (contrat 2.11) : arbres des 18 classes façon Ragnarok 3, compétences à niveaux.
 *
 * Chaque compétence appartient à un arbre (`tree`) : celui d'une classe de départ (partagé par la classe et ses
 * deux évolutions, chacune avec sa propre répartition) ou celui d'une évolution. Les mécaniques et les chiffres
 * viennent de Ragnarok pre-renewal (référence : émulateur rAthena, gardé hors du dépôt) ; formules réécrites,
 * noms et textes à nous. Les données des arbres sont dans `skill-trees.ts` ; ce module porte le modèle, les
 * descriptions générées et les requêtes (arbres d'une classe, apprentissage, ordre par défaut).
 */

import {
  type GroundType,
  AUTO_SKILL_SLOTS,
  BASIC_ATTACK,
  TRAPS,
  baseClassOf,
  isEvolution,
  type Attribute,
  type CompanionType,
  type Element,
  type Job,
  type Race,
  type Size,
  type SkillId,
  type SkillInfo,
  type SkillLevelInfo,
  type SkillTree,
  type StatKey,
  type WeaponType,
  type StatusAilment,
} from "../../../shared/protocol.ts";
import { MELEE_RANGE, SKILL_TREE_SOURCES } from "./skill-trees.ts";

export { BOW_RANGE, MELEE_RANGE } from "./skill-trees.ts";

/** États infligés aux monstres (le contrat 2.12 les complétera : affichage, résistances, soins). */
/** Effets d'état (contrat 2.12, `StatusAilment`). */
export type Ailment = StatusAilment;

/** États qui empêchent un monstre d'agir (et de bouger). `root` empêche seulement de bouger. */
export const DISABLING_AILMENTS: readonly Ailment[] = ["stun", "freeze", "stone", "sleep"];

/** Formules de dégâts propres à une compétence (hors ratio d'ATK ou de MATK). */
export type DamageFormula =
  /** Piège de terre : niveau × (DEX + 75) × (1 + INT / 100). */
  | "land_trap"
  /** Piège à éclats : niveau × (DEX / 2 + 75) × (2 + INT / 100). */
  | "claymore_trap"
  /** Corbeau : par coup, (DEX / 10 + INT / 2 + Serres d'acier × 3 + 40) × 2. */
  | "raven"
  /** Lance de Gunnr : ATK × 8 + 250 + 150 × niveau, ignore la DEF. */
  | "asura"
  /** Charge : 100 % + 100 % par tranche de 3 tuiles parcourues. */
  | "charge"
  /** Roue de braise (2.16) : 150 % + 1 % par emplacement occupé du chariot (dans la limite de sa taille). */
  | "cart_revolution"
  /** Charge du chariot (2.16) : 100 % + (emplacements occupés × niveau / 2) %. */
  | "cart_termination";

export interface DamageEffect {
  kind: "damage";
  /** `physical` : ATK, DEF, peut rater ; `magic` : MATK, MDEF ; `fixed` : montant fixe (`flat` ou `formula`), sans défense. */
  type: "physical" | "magic" | "fixed";
  /** Ratio par coup, en % (100 par défaut). */
  pct?: number;
  /** Nombre de coups (1 par défaut). */
  hits?: number;
  /** Nombre de coups selon la taille du monstre (remplace `hits`). */
  hitsBySize?: Record<Size, number>;
  /** Dégâts fixes (type `fixed`), ou ATK ajoutée à chaque coup (type `physical`). */
  flat?: number;
  formula?: DamageFormula;
  /** Élément ; absent = celui de l'arme (physique, renfort d'élément compris) ou neutre. */
  element?: Element;
  /** Ignore la DEF dure. */
  ignoreDef?: boolean;
  /** Bonus de toucher, en % de chance en plus. */
  hitPct?: number;
  /** Ne blesse que ces races (les autres : 0). */
  onlyRaces?: Race[];
  /** % de ratio en plus par point de FOR contre ces races. */
  strVsRaces?: { races: Race[]; pctPerStr: number };
  /** Plus la DEF (dure + VIT) du monstre est haute, plus ça fait mal : × (DEF + VIT) / 50, ignore la DEF. */
  byDef?: boolean;
  /** Ajoute un jet de MATK à l'ATK (sacré hybride). */
  addMatk?: boolean;
  /** Dégâts répartis entre les monstres touchés. */
  split?: boolean;
}

/** Bonus temporaire : une stat (montant fixe, ou % d'un attribut de base du lanceur), ou un effet sans stat (`flag`). */
export type BuffFlag =
  /** ATK d'arme toujours au maximum. */
  | "max_power"
  /** Plus de malus de taille. */
  | "no_size_penalty"
  /** Pare la prochaine attaque de mêlée et riposte d'un coup critique. */
  | "counter"
  /** Riposte aux frappes reçues par la Morsure de vipère. */
  | "poison_react"
  /** Ne bouge plus et n'attaque plus. */
  | "immobile"
  /** Prochaine incantation plus rapide (consommé). */
  | "next_cast"
  /** Magic Rod (2.25) : annule la prochaine compétence à incantation d'un monstre qui vise le joueur (consommé). */
  | "magic_rod"
  /** Ouvre la Lance de Gunnr. */
  | "fury"
  /** Élément de l'arme. */
  | "endow";

export interface BuffEffect {
  kind: "buff";
  stat?: StatKey;
  amount?: number;
  /** Montant en plus : 1 par tranche de `per` points de l'attribut total du lanceur. */
  scale?: { attr: Attribute; per: number };
  /** Montant en plus : `per` × niveau de Leçon de lyre du lanceur. */
  lesson?: number;
  /** Montant = `pct` % de l'attribut de base de la cible (Concentration de Skaði). */
  ofBase?: { attr: Attribute; pct: number };
  durationMs: number;
  /** Seulement avec l'un de ces types d'arme. */
  weapons?: WeaponType[];
  flag?: BuffFlag;
  element?: Element;
  /** Chance de réussite, en %. */
  chancePct?: number;
  /** Montant différent pour les membres du groupe (Fièvre de la forge, Force de Brokkr). */
  partyAmount?: number;
  /** Types d'arme qui en profitent chez les membres du groupe, à la place de `weapons` (Fièvre de la forge). */
  partyWeapons?: WeaponType[];
}

export type SkillEffect =
  | DamageEffect
  /** Dégâts sur la durée : `pct` % au total (ou `flat` au total pour `fixed`), répartis sur `durationMs`. */
  | { kind: "dot"; type: "physical" | "magic" | "fixed"; pct?: number; flat?: number; durationMs: number; element?: Element }
  /** Affaiblissement d'un monstre (`pct` négatif = renforcement, Défi de Týr). */
  | { kind: "debuff"; stat: "attack" | "defense" | "speed"; pct: number; durationMs: number; chancePct?: number }
  | { kind: "ailment"; ailment: Ailment; chancePct: number; durationMs: number }
  /** Le monstre prend le lanceur pour cible. */
  | { kind: "taunt" }
  /** Soin : formule de Ragnarok `(niveau + INT) / 8 × factor`, ou `flat`. */
  | { kind: "heal"; factor?: number; flat?: number }
  /** Soin sur la durée : formule au total, ou `flat` par intervalle. */
  | { kind: "hot"; factor?: number; flat?: number; durationMs: number }
  | BuffEffect
  /** Repousse le monstre de `tiles` tuiles (arrêté par les obstacles). */
  | { kind: "knockback"; tiles: number }
  | { kind: "summon"; companion: CompanionType; durationMs: number }
  /** Homoncule (2.21) : l'appelle, ou le renvoie s'il est déjà là (Call Homunculus / Vaporize). */
  | { kind: "homun_call" }
  /** Homoncule mort (2.21) : ramené à la vie avec `hpPct` % de ses PV, et appelé. */
  | { kind: "homun_revive"; hpPct: number }
  /** Larcin : chance de voler un objet du butin du monstre, une fois par monstre. */
  | { kind: "steal"; chancePct: number }
  /** Bourse d'autrui : vole des pièces, une fois par monstre. */
  | { kind: "mug"; chancePct: number; perLevel: number }
  | { kind: "resurrect"; hpPct: number }
  /** Barrière : absorbe `hpPct` % des PV max de la cible en dégâts, `hits` coups au plus. */
  | { kind: "barrier"; hpPct: number; hits: number; durationMs: number }
  /** Le prochain coup sur le monstre fait double dégâts. */
  | { kind: "mark" }
  | { kind: "hide"; durationMs: number; move: boolean }
  | { kind: "spheres"; count: number; max: number }
  /** Le lanceur encaisse les coups portés à l'allié tant qu'il reste à `range` tuiles. */
  | { kind: "devotion"; durationMs: number; range: number }
  /** Retire garde, accélération et renforts d'un monstre. */
  | { kind: "dispel"; chancePct: number }
  /** Retire ces états de l'allié (contrat 2.12). */
  | { kind: "cure"; ailments: Ailment[] }
  /** Fonce jusqu'à la cible. */
  | { kind: "charge" }
  /**
   * Turn Undead (Ragnarok) : sur un monstre d'élément mort-vivant hors boss, chance en ‰ de le détruire d'un coup
   * = 20 × niveau + CHA + INT + niveau de base + 200 × (1 − PV / PV max) ; sinon (ou sur un boss) dégâts sacrés
   * fixes = niveau de base + INT + 10 × niveau. Sans effet sur les autres monstres.
   */
  | { kind: "turn_undead" }
  /**
   * Spell Breaker (Ragnarok) : interrompt l'incantation en cours du monstre ; au niveau `drainFromLevel` et plus,
   * lui retire aussi `drainPct` % de ses PV max, rendus au lanceur.
   */
  | { kind: "spell_break"; drainPct: number }
  /**
   * Zone au sol (2.25) : Safety Wall sous l'allié visé (bloque `hits` coups de mêlée), Fire Wall en mur de trois cases
   * entre le lanceur et le monstre visé (chaque case frappe à `pct` % de MATK en feu et repousse, `hits` fois),
   * Land Protector centré sur le lanceur. Durée `durationMs`, rayon `radius` (par case).
   */
  | { kind: "ground"; ground: GroundType; radius: number; durationMs: number; hits?: number; pct?: number }
  /** Lancer de potion : la potion la plus faible de l'inventaire soigne l'allié, `pct` % de son effet. */
  | { kind: "potion"; pct: number };

export type PassiveEffect =
  /** Stat en plus, éventuellement seulement avec certains types d'arme. */
  | { kind: "stat"; stat: StatKey; amount: number; weapons?: WeaponType[] }
  /** ATK en plus contre des races (comme une maîtrise : ignore la DEF). */
  | { kind: "raceAtk"; races: Race[]; atk: number }
  /** Dégâts reçus de ces races réduits de `flat`. */
  | { kind: "raceReduce"; races: Race[]; flat: number }
  /** Dégâts infligés à ces races en plus et reçus en moins, en %. */
  | { kind: "raceDamage"; races: Race[]; pct: number }
  /** Dégâts reçus de cet élément en moins, en %. */
  | { kind: "elementResist"; element: Element; pct: number }
  /** Régénération en plus à chaque intervalle : `flat` + PV max × `maxHpPermil` / 1000. */
  | { kind: "regen"; flat: number; maxHpPermil: number }
  /** Sous `belowPct` % des PV : stat en plus. */
  | { kind: "lowHp"; belowPct: number; stat: StatKey; amount: number }
  /**
   * Déclenchement sur l'attaque normale : chance (`chancePct`, ou CHA × 0,3 % pour `luk`) de remplacer le coup
   * par `hits` coups à `pct` %, ou de lancer une compétence (`cast`, à son niveau appris borné par `maxLevel`),
   * ou d'ajouter un coup à `extraPct` %, ou de voler (`steal`). `chain` : compétence enchaînée ensuite.
   */
  | {
      kind: "proc";
      chancePct: number | "luk";
      weapons?: WeaponType[];
      hits?: number;
      pct?: number;
      extraPct?: number;
      cast?: SkillId[];
      maxLevel?: number;
      chain?: SkillId;
      steal?: boolean;
    }
  | { kind: "currencyPct"; pct: number }
  | { kind: "shopPct"; pct: number }
  /** Une compétence plus forte et plus précise. */
  | { kind: "skillBoost"; skill: SkillId; pct: number; hitPct: number }
  /** Fabrication : chance de réussite en plus (`armor` : seulement armures, `weapon` : seulement armes). */
  | { kind: "craftPct"; pct: number; only?: "weapon" | "armor" | "potion" }
  /** Chariot (2.16) : emplacements du chariot. */
  | { kind: "cart"; slots: number }
  | { kind: "potionPct"; pct: number }
  /** Dégâts du corbeau en plus (utilisé par la formule `raven`). */
  | { kind: "ravenAtk"; flat: number }
  /** Dégâts des compagnons en plus, en %. */
  | { kind: "companionPct"; pct: number }
  /**
   * Chance de tirer une deuxième fois le butin, en %, limitée aux composants visés : `weapon` = forge d'arme
   * (Flair du nain), `potion` = potions que la Préparation débloque (Cueillette). Vaut aussi pour le groupe.
   */
  | { kind: "lootPct"; pct: number; scope: "weapon" | "potion" }
  /** Portée en plus avec ces armes (attaque normale et compétences à l'arc). */
  | { kind: "range"; tiles: number; weapons: WeaponType[] }
  /** Corbeau compagnon (ornement), requis par l'Assaut de Huginn. */
  | { kind: "raven" }
  /** Reprend la dernière compétence d'attaque de monstre subie sur l'attaque normale suivante. */
  | { kind: "mimic" }
  /**
   * Deux armes (2.23, Righthand / Lefthand Mastery) : dégâts de l'attaque normale de cette main, en %, quand une
   * arme est portée en main gauche. Sans la maîtrise : main droite 50 %, main gauche 30 % (Ragnarok).
   */
  | { kind: "hand"; hand: "right" | "left"; pct: number };

/** Conditions pour lancer la compétence. */
export interface SkillNeeds {
  weapons?: WeaponType[];
  shield?: boolean;
  /** Caché (Fondu dans l'ombre, Pas d'ombre). */
  hidden?: boolean;
  /** Plumes consommées (`all` : toutes, au moins une). */
  spheres?: number | "all";
  /** Renfort actif requis (Serment de Freyja pour la Lance de Gunnr). */
  buff?: SkillId;
  /** PV de la cible sous ce % (Éclat de venin). */
  targetHpBelowPct?: number;
  /** % des PV actuels du lanceur coûtés. */
  hpCostPct?: number;
  /** Pièces coûtées. */
  currency?: number;
  /** Une potion dans l'inventaire (Lancer de potion). */
  potion?: boolean;
  /** Corbeau requis (Lien de Huginn). */
  raven?: boolean;
}

/** Données d'une compétence à un niveau (le serveur seul les lit ; le client reçoit `SkillLevelInfo`). */
export interface SkillLevelDef extends SkillLevelInfo {
  effects: SkillEffect[];
  passives: PassiveEffect[];
  needs: SkillNeeds;
}

export interface SkillDef extends Omit<SkillInfo, "levels"> {
  levels: SkillLevelDef[];
  /** Enchaînée par une autre (Göndul, Hrist) : ni lancée à la main, ni dans l'ordre. */
  chained?: boolean;
  /** Chant ou danse : un seul à la fois par lanceur (le nouveau remplace l'ancien). */
  song?: boolean;
}

/** Source d'une compétence : chaque champ chiffré peut dépendre du niveau. */
type PerLevel<T> = T | ((lv: number) => T);

export interface SkillSource {
  id: SkillId;
  name: string;
  tree: Job | null;
  maxLevel: number;
  target: SkillInfo["target"];
  requires?: Record<SkillId, number>;
  element?: Element;
  damage?: "physical" | "magic";
  range?: PerLevel<number>;
  cooldownMs?: PerLevel<number>;
  castMs?: PerLevel<number>;
  afterCastMs?: PerLevel<number>;
  area?: PerLevel<{ radius: number; center: "self" | "target" } | undefined>;
  effects?: (lv: number) => SkillEffect[];
  passives?: (lv: number) => PassiveEffect[];
  needs?: PerLevel<SkillNeeds>;
  basic?: true;
  chained?: true;
  song?: true;
  /** Piège au sol (2.22). */
  trap?: true;
  /** Phrase ajoutée à la description (mécanique non chiffrée). */
  note?: PerLevel<string>;
}

function at<T>(v: PerLevel<T> | undefined, lv: number, fallback: T): T {
  if (v === undefined) return fallback;
  return typeof v === "function" ? (v as (lv: number) => T)(lv) : v;
}

// ---------------------------------------------------------------------------
// Descriptions
// ---------------------------------------------------------------------------

const STAT_LABEL: Record<StatKey, string> = {
  str: "FOR",
  agi: "AGI",
  vit: "VIT",
  int: "INT",
  dex: "DEX",
  luk: "CHA",
  maxHp: "PV max",
  maxHpPct: "PV max",
  atk: "ATK",
  atkPct: "ATK",
  matk: "MATK",
  matkPct: "MATK",
  def: "DEF",
  mdef: "MDEF",
  defSoft: "DEF douce",
  mdefSoft: "MDEF douce",
  hit: "HIT",
  flee: "FLEE",
  perfectDodge: "esquive parfaite",
  crit: "critique",
  aspd: "ASPD",
  aspdPct: "vitesse d'attaque",
  castPct: "vitesse d'incantation",
  healPct: "soins",
  delayPct: "délai après lancer réduit",
  moveSpeedPct: "vitesse de marche",
  damageReductionPct: "dégâts reçus réduits",
  rangedReductionPct: "dégâts à distance reçus réduits",
  reflectPct: "dégâts de mêlée renvoyés",
  blockPct: "chance de bloquer",
};

const WEAPON_LABEL: Record<WeaponType, string> = {
  sword_1h: "l'épée",
  spear_1h: "la lance",
  mace: "la masse",
  axe_1h: "la hache",
  axe_2h: "la hache à deux mains",
  staff: "le bâton",
  bow: "l'arc",
  dagger: "la dague",
  katar: "le katar",
  instrument: "l'instrument",
  book: "le livre",
  sword_2h: "l'épée à deux mains",
  spear_2h: "la lance à deux mains",
  knuckle: "les gantelets (ou les mains nues)",
};

const ELEMENT_LABEL: Record<Element, string> = {
  neutral: "neutre",
  water: "d'eau",
  earth: "de terre",
  fire: "de feu",
  wind: "de vent",
  poison: "de poison",
  holy: "sacré",
  dark: "des ténèbres",
  ghost: "d'esprit",
  undead: "de mort-vivant",
};

const RACE_LABEL: Record<Race, string> = {
  formless: "informes",
  undead: "morts-vivants",
  brute: "bêtes",
  plant: "plantes",
  insect: "insectes",
  fish: "poissons",
  demon: "démons",
  demihuman: "humanoïdes",
  angel: "anges",
  dragon: "dragons",
};

const AILMENT_LABEL: Record<Ailment, string> = {
  stun: "étourdir",
  freeze: "geler",
  stone: "pétrifier",
  sleep: "endormir",
  root: "immobiliser",
  blind: "aveugler",
  silence: "rendre muet",
  poison: "empoisonner",
  bleeding: "faire saigner",
  curse: "maudire",
  confusion: "désorienter",
};

/** Nom des états, pour les textes d'aide. */
export const AILMENT_NAME: Record<Ailment, string> = {
  poison: "poison",
  stun: "étourdissement",
  freeze: "gel",
  stone: "pétrification",
  sleep: "sommeil",
  curse: "malédiction",
  silence: "silence",
  blind: "cécité",
  confusion: "confusion",
  bleeding: "saignement",
  root: "entraves",
};

const COMPANION_LABEL: Record<CompanionType, string> = {
  homunculus: "son homoncule",
  carnivorous_sprout: "une plante carnivore",
};

function num(n: number): string {
  return String(Math.round(n * 100) / 100).replace(".", ",");
}

function seconds(ms: number): string {
  return `${num(ms / 1000)} s`;
}

function list(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
}

/** Types d'arme : il suffit d'en porter un (« l'épée ou la lance »). */
function weapons(ws: WeaponType[]): string {
  const items = ws.map((w) => WEAPON_LABEL[w]);
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ou ${items[items.length - 1]}`;
}

/** « 15 % » pour les stats en pourcentage (et le critique, en dixièmes), sinon « 10 ». */
function statAmount(stat: StatKey, amount: number): string {
  if (stat === "crit" || stat === "perfectDodge") return `${num(amount / 10)} %`;
  if (stat.endsWith("Pct") || stat === "def" || stat === "mdef") return `${num(amount)} %`;
  return num(amount);
}

function statPhrase(stat: StatKey, amount: number): string {
  const sign = amount >= 0 ? "+" : "−";
  return `${sign}${statAmount(stat, Math.abs(amount))} ${STAT_LABEL[stat]}`;
}

function formulaText(f: DamageFormula, lv: number): string {
  switch (f) {
    case "land_trap":
      return `${lv} × (DEX + 75) × (1 + INT / 100) dégâts`;
    case "claymore_trap":
      return `${lv} × (DEX / 2 + 75) × (2 + INT / 100) dégâts`;
    case "raven":
      return "(DEX / 10 + INT / 2 + 3 × Serres d'acier + 40) × 2 dégâts par coup";
    case "asura":
      return `ATK × 8 + ${250 + 150 * lv} dégâts, sans DEF`;
    case "charge":
      return "100 % de l'ATK, +100 % par tranche de 3 tuiles parcourues,";
    case "cart_revolution":
      return "150 % de l'ATK, +1 % par objet rangé dans le chariot,";
    case "cart_termination":
      return `100 % de l'ATK, +${num(lv / 2)} % par objet rangé dans le chariot,`;
  }
}

function describeEffect(e: SkillEffect, s: SkillSource, lv: number, area: { radius: number; center: "self" | "target" } | undefined): string {
  const enemies = area
    ? `aux monstres à ${num(area.radius)} tuiles ${area.center === "self" ? "autour de vous" : "autour de la cible"}`
    : "à la cible";
  const allies =
    area !== undefined
      ? `à vous et votre groupe à ${num(area.radius)} tuiles`
      : s.target === "self"
        ? "à vous"
        : "à un allié ou vous-même";
  switch (e.kind) {
    case "damage": {
      const element = e.element ?? s.element;
      const kind = element && element !== "neutral" ? ` ${ELEMENT_LABEL[element]}` : "";
      const hits = e.hitsBySize
        ? `${e.hitsBySize.small} coup(s) contre un petit monstre, ${e.hitsBySize.medium} contre un moyen, ${e.hitsBySize.large} contre un grand, `
        : (e.hits ?? 1) > 1
          ? `${e.hits} coups de `
          : "";
      let base: string;
      if (e.formula) base = formulaText(e.formula, lv);
      else if (e.type === "fixed") base = `${num(e.flat ?? 0)} dégâts`;
      else base = `${num(e.pct ?? 100)} % de ${e.type === "magic" ? "la MATK" : e.addMatk ? "l'ATK + MATK" : "l'ATK"}`;
      let txt = `Inflige ${hits}${base}${kind ? ` en dégâts${kind}` : ""} ${enemies}`;
      if (e.split) txt += ", répartis entre eux";
      txt += ".";
      if (e.flat && e.type === "physical") txt += ` +${e.flat} ATK par coup.`;
      if (e.ignoreDef || e.byDef) txt += " Ignore la DEF.";
      if (e.byDef) txt += " Multiplié par (DEF + VIT du monstre) / 50.";
      if (e.hitPct) txt += ` +${e.hitPct} % de chance de toucher.`;
      if (e.onlyRaces) txt += ` Ne blesse que les ${list(e.onlyRaces.map((r) => RACE_LABEL[r]))}.`;
      if (e.strVsRaces) txt += ` +${e.strVsRaces.pctPerStr} % par point de FOR contre les ${list(e.strVsRaces.races.map((r) => RACE_LABEL[r]))}.`;
      return txt;
    }
    case "dot": {
      const element = e.element ?? s.element;
      const kind = element && element !== "neutral" ? ` ${ELEMENT_LABEL[element]}` : "";
      const base = e.type === "fixed" ? `${num(e.flat ?? 0)} dégâts` : `${num(e.pct ?? 0)} % de ${e.type === "magic" ? "la MATK" : "l'ATK"}`;
      return `Inflige ${base}${kind ? ` en dégâts${kind}` : ""} sur ${seconds(e.durationMs)} ${enemies}.`;
    }
    case "debuff": {
      const label = e.stat === "attack" ? "l'ATK" : e.stat === "defense" ? "la DEF" : "la vitesse (marche et attaque)";
      const verb = e.pct >= 0 ? "Réduit" : "Augmente";
      const chance = e.chancePct !== undefined && e.chancePct < 100 ? `${e.chancePct} % de chance : ` : "";
      return `${chance}${verb} ${label} ${area ? "des monstres touchés" : "de la cible"} de ${Math.abs(e.pct)} % pendant ${seconds(e.durationMs)}.`;
    }
    case "ailment":
      return `${e.chancePct} % de chance d'${AILMENT_LABEL[e.ailment]} ${area ? "chaque monstre touché" : "la cible"} (${seconds(e.durationMs)}).`;
    case "taunt":
      return "Le monstre vous prend pour cible.";
    case "heal":
      return e.flat !== undefined ? `Rend ${e.flat} PV ${allies}.` : `Rend (niveau + INT) / 8 × ${e.factor} PV ${allies}.`;
    case "hot":
      return e.flat !== undefined
        ? `Rend ${e.flat} PV par seconde pendant ${seconds(e.durationMs)} ${allies}.`
        : `Rend (niveau + INT) / 8 × ${e.factor} PV sur ${seconds(e.durationMs)} ${allies}.`;
    case "buff": {
      const parts: string[] = [];
      if (e.stat) {
        if (e.ofBase) parts.push(`+${e.ofBase.pct} % ${STAT_LABEL[e.ofBase.attr]} de base`);
        else {
          let p = statPhrase(e.stat, e.amount ?? 0);
          if (e.scale) p += ` (+1 par ${e.scale.per} ${STAT_LABEL[e.scale.attr]})`;
          if (e.lesson) p += ` (+${e.lesson} par niveau de Leçon de lyre)`;
          parts.push(p);
        }
      }
      switch (e.flag) {
        case "max_power":
          parts.push("ATK d'arme toujours au maximum");
          break;
        case "no_size_penalty":
          parts.push("plus de malus de taille");
          break;
        case "counter":
          parts.push("pare la prochaine attaque de mêlée et riposte d'un coup critique");
          break;
        case "poison_react":
          parts.push("riposte aux coups reçus par une Morsure de vipère (une chance sur deux)");
          break;
        case "immobile":
          parts.push("ne bouge ni n'attaque plus");
          break;
        case "next_cast":
          parts.push("pour la prochaine incantation seulement");
          break;
        case "magic_rod":
          parts.push("annule la prochaine compétence à incantation d'un monstre qui vous vise et rend 20 % par niveau de ses dégâts en PV");
          break;
        case "fury":
          parts.push("ouvre la Lance de Gunnr");
          break;
        case "endow":
          parts.push(`arme d'élément ${ELEMENT_LABEL[e.element ?? "neutral"].replace(/^d'|^de /, "")}`);
          break;
      }
      const cond = e.weapons ? ` (avec ${weapons(e.weapons)})` : "";
      const partyCond = e.partyWeapons ? `, avec une arme de mêlée` : "";
      const chance = e.chancePct !== undefined && e.chancePct < 100 ? `${e.chancePct} % de chance : ` : "";
      const party = e.partyAmount !== undefined && e.stat ? ` Membres du groupe : ${statPhrase(e.stat, e.partyAmount)}${partyCond}.` : "";
      return `${chance}${capitalize(parts.join(", "))}${cond} ${allies} pendant ${seconds(e.durationMs)}.${party}`;
    }
    case "knockback":
      return `Repousse de ${e.tiles} tuiles.`;
    case "summon":
      return `Invoque ${COMPANION_LABEL[e.companion]} qui combat à vos côtés (${seconds(e.durationMs)}).`;
    case "homun_call":
      return "Appelle votre homoncule (fenêtre Homoncule pour en créer un), ou le renvoie s'il est déjà là.";
    case "homun_revive":
      return `Ramène votre homoncule à la vie avec ${e.hpPct} % de ses PV. L'auto-combat la lance seul.`;
    case "steal":
      return `${e.chancePct} % de chance (+ DEX) de voler un objet du butin du monstre, une fois par monstre.`;
    case "mug":
      return `${e.chancePct} % de chance de voler jusqu'à niveau du monstre × ${e.perLevel} pièces, une fois par monstre.`;
    case "resurrect":
      return `Relève un allié mort avec ${e.hpPct} % de ses PV.`;
    case "barrier":
      return `Barrière ${allies} : absorbe ${e.hpPct} % de ses PV max en dégâts, ${e.hits} coups au plus, ${seconds(e.durationMs)}.`;
    case "mark":
      return "Le prochain coup porté au monstre fait double dégâts.";
    case "hide":
      return e.move
        ? `Vous rend invisible aux monstres pendant ${seconds(e.durationMs)} ; vous pouvez bouger, attaquer vous révèle.`
        : `Vous cache pendant ${seconds(e.durationMs)} : les monstres vous oublient, vous ne bougez plus.`;
    case "spheres":
      return `Invoque ${e.count} plume (${e.max} au plus) : +3 ATK par plume, consommées par certaines compétences.`;
    case "devotion":
      return `Vous encaissez les coups portés à l'allié pendant ${seconds(e.durationMs)}, tant qu'il reste à ${num(e.range)} tuiles.`;
    case "ground":
      if (e.ground === "safety_wall")
        return `Pose sous l'allié un mur de protection (${num(e.radius)} tuile) qui bloque ${e.hits} coups de mêlée des monstres, pendant ${seconds(e.durationMs)}.`;
      if (e.ground === "fire_wall")
        return `Dresse entre vous et le monstre un mur de feu de trois cases : chaque case frappe à ${e.pct} % de la MATK en feu et repousse le monstre qui la traverse, ${e.hits} fois, pendant ${seconds(e.durationMs)}.`;
      return `Protège le sol autour de vous (${num(e.radius)} tuiles) pendant ${seconds(e.durationMs)} : les monstres n'y lancent plus de compétences, et les pièges et autres zones au sol y disparaissent.`;
    case "turn_undead":
      return "Mort-vivant seulement (hors boss) : chance de le détruire d'un coup, 20 ‰ par niveau + CHA + INT + niveau + jusqu'à 200 ‰ selon ses PV perdus ; sinon niveau + INT + 10 × niveau de compétence en dégâts sacrés.";
    case "spell_break":
      return e.drainPct > 0 ? `Interrompt l'incantation de la cible et lui retire ${e.drainPct} % de ses PV max, que vous récupérez.` : "Interrompt l'incantation de la cible.";
    case "dispel":
      return `${e.chancePct} % de chance de retirer garde, accélération et renforts de la cible.`;
    case "cure":
      return `Soigne l'allié : ${e.ailments.map((a) => AILMENT_NAME[a]).join(", ")}.`;
    case "charge":
      return "Fonce jusqu'à la cible.";
    case "potion":
      return `Lance la potion la plus faible de l'inventaire : soigne l'allié de ${e.pct} % de son effet.`;
  }
}

function describePassive(e: PassiveEffect, lv: number): string {
  switch (e.kind) {
    case "stat":
      return `${statPhrase(e.stat, e.amount)}${e.weapons ? ` avec ${weapons(e.weapons)}` : ""}.`;
    case "raceAtk":
      return `+${e.atk} ATK contre les ${list(e.races.map((r) => RACE_LABEL[r]))}.`;
    case "raceReduce":
      return `Dégâts reçus des ${list(e.races.map((r) => RACE_LABEL[r]))} réduits de ${e.flat}.`;
    case "raceDamage":
      return `+${e.pct} % de dégâts contre les ${list(e.races.map((r) => RACE_LABEL[r]))} et ${e.pct} % de dégâts reçus en moins.`;
    case "elementResist":
      return `Dégâts ${ELEMENT_LABEL[e.element]} reçus réduits de ${e.pct} %.`;
    case "regen":
      return `Régénération : +${e.flat} PV et +${num(e.maxHpPermil / 10)} % des PV max à chaque intervalle.`;
    case "lowHp":
      return `Sous ${e.belowPct} % des PV : ${statPhrase(e.stat, e.amount)}.`;
    case "proc": {
      const chance = e.chancePct === "luk" ? "CHA × 0,3 %" : `${num(e.chancePct)} %`;
      const cond = e.weapons ? ` avec ${weapons(e.weapons)}` : "";
      let what: string;
      if (e.cast) what = `lance ${e.cast.length > 1 ? "une rune de trait apprise" : "la compétence"}${e.maxLevel ? ` (niveau ${e.maxLevel} au plus)` : ""}`;
      else if (e.steal) what = "tente un Larcin";
      else if (e.extraPct !== undefined) what = `frappe une seconde fois à ${e.extraPct} %`;
      else what = `frappe ${e.hits} fois${e.pct && e.pct !== 100 ? ` (${e.pct} % au total)` : ""}`;
      const chain = e.chain ? " Peut enchaîner sur la compétence suivante." : "";
      return `Attaque normale${cond} : ${chance} de chance qu'elle ${what}.${chain}`;
    }
    case "currencyPct":
      return `+${e.pct} % de pièces au recyclage (Ragnarok : vente aux marchands).`;
    case "shopPct":
      return `Boutique ${e.pct} % moins chère.`;
    case "skillBoost":
      return `La compétence liée fait +${e.pct} % de dégâts et +${e.hitPct} % de chance de toucher.`;
    case "craftPct":
      return `Fabrication${e.only === "weapon" ? " d'armes" : e.only === "armor" ? " d'armures" : e.only === "potion" ? " de potions" : ""} : +${e.pct} % de réussite.`;
    case "cart":
      return `Chariot de ${e.slots} emplacements, ouvert partout hors combat, sans ralentir.`;
    case "potionPct":
      return `Potions +${e.pct} % plus efficaces.`;
    case "ravenAtk":
      return `Corbeau : +${e.flat} dégâts par coup.`;
    case "companionPct":
      return `Compagnons : +${e.pct} % de dégâts.`;
    case "lootPct":
      return e.scope === "weapon"
        ? `${e.pct} % de chance de tirer une seconde fois les composants de forge d'arme (composant principal des armes, pierres élémentaires, éclats d'étoile). Vaut aussi pour le groupe.`
        : `${e.pct} % de chance de tirer une seconde fois les composants des potions que vous savez préparer. Vaut aussi pour le groupe.`;
    case "range":
      return `+${num(e.tiles)} tuiles de portée avec ${weapons(e.weapons)}.`;
    case "raven":
      return "Le corbeau Huginn vous accompagne.";
    case "hand":
      return `Avec une arme dans chaque main, la main ${e.hand === "right" ? "droite" : "gauche"} frappe à ${e.pct} % (${e.hand === "right" ? 50 : 30} % sans la maîtrise).`;
    case "mimic":
      return `Quand une compétence d'attaque de monstre vous touche, votre attaque normale suivante la reprend (ratio, coups, élément). +${lv} % de vitesse d'attaque.`;
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function describeNeeds(n: SkillNeeds): string[] {
  const out: string[] = [];
  if (n.weapons) out.push(`Exige ${weapons(n.weapons)}.`);
  if (n.shield) out.push("Exige un bouclier.");
  if (n.hidden) out.push("Seulement caché.");
  if (n.spheres === "all") out.push("Consomme toutes les plumes (au moins une).");
  else if (n.spheres) out.push(`Consomme ${n.spheres} plume${n.spheres > 1 ? "s" : ""}.`);
  if (n.buff) out.push("Exige le Serment de Freyja.");
  if (n.targetHpBelowPct) out.push(`Cible sous ${n.targetHpBelowPct} % de ses PV.`);
  if (n.hpCostPct) out.push(`Coûte ${n.hpCostPct} % des PV actuels.`);
  if (n.currency) out.push(`Coûte ${n.currency} pièces.`);
  if (n.potion) out.push("Exige une potion.");
  if (n.raven) out.push("Exige le Lien de Huginn.");
  return out;
}

function describeLevel(s: SkillSource, lv: number, def: SkillLevelDef): string {
  const parts: string[] = [];
  if (s.basic) parts.push("Attaque normale, au rythme de l'ASPD. Portée de l'arc à l'arc, sinon mêlée.");
  if (s.chained) parts.push("Enchaînée automatiquement.");
  if (s.trap) parts.push(`Pose un piège au sol sur le chemin du monstre visé (${TRAPS.maxPerPlayer} au plus, ${seconds(TRAPS.lifetimeMs)}) ; le premier monstre qui passe dessus le déclenche.`);
  for (const p of def.passives) parts.push(describePassive(p, lv));
  for (const e of def.effects) parts.push(describeEffect(e, s, lv, def.area));
  const note = at(s.note, lv, "");
  if (note) parts.push(note);
  parts.push(...describeNeeds(def.needs));
  if (def.castMs > 0) parts.push(`Incantation : ${seconds(def.castMs)}, réduite par la DEX.`);
  return parts.join(" ");
}

// ---------------------------------------------------------------------------
// Registre
// ---------------------------------------------------------------------------

/**
 * Recharge minimale des coups physiques sans incantation, en ms par 100 % d'ATK infligés (tous coups compris).
 * Sans PM (choix du 16/12/2026), rien ne bornait plus les gros coups de Ragnarok (Bash 400 % toutes les 2 s) ;
 * cette recharge joue le rôle des PM (choix de Gauthier du 18/12/2026 : rallonger les recharges, règle des 60 %).
 * Les sorts restent bornés par leur incantation.
 */
export const PHYSICAL_COOLDOWN_PER_100_PCT = 1500;

/**
 * Tempo par classe (règle des 60 % pour les évolutions, choix de Gauthier du 18/12/2026) : multiplie la recharge et
 * l'incantation des compétences offensives lancées par cette classe. Au-dessus de 1 : classe freinée ; en dessous :
 * classe poussée. Classes de départ calées au bot (`scripts/balance-60.ts`) ; évolutions calées le 18/12/2026 sur leurs
 * barres types (`content/reference-builds.ts`, `scripts/balance-evolutions.ts`) : les évolutions de dégâts à 60 % au
 * moins de la plus rapide, les hybrides vers 70 %.
 */
export const JOB_TEMPO: Partial<Record<Job, number>> = {
  merchant: 0.3,
  thunder: 6.7,
  bulwark: 3.8,
  smith: 5.5,
  alchemist: 2.2,
  runecaster: 1.12,
  skald: 0.3,
  hunter: 1.42,
  shadowblade: 1.1,
  vargr: 0.3,
  valkyrie: 0.8,
};

/**
 * Frein de l'attaque normale par classe (18/12/2026) : multiplie le délai entre deux attaques normales, pour les
 * classes dont les dégâts viennent surtout de l'attaque normale et de leurs renforts (que `JOB_TEMPO` ne touche pas).
 */
export const JOB_ATTACK_TEMPO: Partial<Record<Job, number>> = {
  smith: 1.32,
  volva: 1.4,
};

/** Tempo de `job` pour `skill` (1 hors compétence offensive ou classe sans réglage). */
export function jobTempo(job: Job, skill: SkillDef): number {
  if (skill.basic || !skill.levels[0]!.effects.some((e) => e.kind === "damage" || e.kind === "dot")) return 1;
  return JOB_TEMPO[job] ?? 1;
}

/** Coefficient d'un coup de zone dans la recharge minimale : il touche en général plusieurs monstres. */
export const AREA_BURST_FACTOR = 2;
/** Part d'ATK retenue pour un coup à formule propre : 150 % par défaut, chariot plein pour ceux du chariot (2.16). */
function formulaBurstPct(formula: DamageFormula, lv: number): number {
  if (formula === "cart_revolution") return 250;
  if (formula === "cart_termination") return 100 + 50 * lv;
  return 150;
}

/** Part d'ATK totale d'un niveau de compétence physique sans incantation (0 sinon), zone comptée double. */
function physicalBurstPct(effects: SkillEffect[], castMs: number, area: boolean, lv: number): number {
  if (castMs > 0) return 0;
  let pct = 0;
  for (const e of effects) {
    if (e.kind !== "damage" || e.type !== "physical") continue;
    // Coups selon la taille (Perçée) : on retient la taille moyenne.
    const hits = e.hitsBySize ? e.hitsBySize.medium : (e.hits ?? 1);
    pct += (e.formula ? formulaBurstPct(e.formula, lv) : (e.pct ?? 100)) * hits;
  }
  return area ? pct * AREA_BURST_FACTOR : pct;
}

function buildSkill(s: SkillSource): SkillDef {
  const levels: SkillLevelDef[] = [];
  for (let lv = 1; lv <= s.maxLevel; lv++) {
    const passive = s.target === "passive";
    const def: SkillLevelDef = {
      description: "",
      range: at(s.range, lv, passive ? 0 : MELEE_RANGE),
      cooldownMs: at(s.cooldownMs, lv, 0),
      castMs: at(s.castMs, lv, 0),
      afterCastMs: at(s.afterCastMs, lv, passive || s.basic ? 0 : 500),
      effects: s.effects?.(lv) ?? [],
      passives: s.passives?.(lv) ?? [],
      needs: at(s.needs, lv, {}),
    };
    const area = at(s.area, lv, undefined);
    if (!s.basic) {
      const burst = physicalBurstPct(def.effects, def.castMs, !!area, lv) / 100;
      def.cooldownMs = Math.max(def.cooldownMs, Math.round(burst * PHYSICAL_COOLDOWN_PER_100_PCT));
    }
    if (area) def.area = area;
    def.description = describeLevel(s, lv, def);
    levels.push(def);
  }
  const skill: SkillDef = {
    id: s.id,
    name: s.name,
    tree: s.tree,
    target: s.target,
    maxLevel: s.maxLevel,
    requires: Object.entries(s.requires ?? {}).map(([skill, level]) => ({ skill, level })),
    levels,
  };
  if (s.element) skill.element = s.element;
  if (s.damage) skill.damage = s.damage;
  if (s.basic) skill.basic = true;
  if (s.chained) skill.chained = true;
  if (s.song) skill.song = true;
  if (s.trap) skill.trap = true;
  if (isSupportDef(skill)) skill.support = true;
  return skill;
}

/** Effets d'un renfort : posent quelque chose de durable sur soi ou un allié. */
const SUPPORT_KINDS: ReadonlySet<SkillEffect["kind"]> = new Set(["buff", "barrier", "devotion"]);
/** Effets qui excluent la liste de soutien : soins, résurrection, dégâts, invocation, cachette… */
const NOT_SUPPORT_KINDS: ReadonlySet<SkillEffect["kind"]> = new Set([
  "heal", "resurrect", "potion", "cure", "damage", "dot", "summon", "hide", "spheres", "charge", "taunt", "ground",
]);

/** Postures de combat (riposte, prochaine incantation, immobile) : restent sur la barre, au bon moment. */
const COMBAT_FLAGS: ReadonlySet<BuffFlag> = new Set(["counter", "next_cast", "immobile", "magic_rod"]);

/**
 * Renfort (liste de soutien) : sur soi ou un allié, au moins un effet durable, aucun soin ni dégât, pas une
 * posture de combat.
 */
function isSupportDef(skill: SkillDef): boolean {
  if (skill.basic || skill.chained || (skill.target !== "self" && skill.target !== "ally")) return false;
  const effects = skill.levels.flatMap((l) => l.effects);
  if (effects.some((e) => e.kind === "buff" && e.flag && COMBAT_FLAGS.has(e.flag))) return false;
  const kinds = new Set(effects.map((e) => e.kind));
  return [...kinds].some((k) => SUPPORT_KINDS.has(k)) && ![...kinds].some((k) => NOT_SUPPORT_KINDS.has(k));
}

export const SKILLS: SkillDef[] = SKILL_TREE_SOURCES.map(buildSkill);

/**
 * Compétences retirées du jeu : oubliées au chargement d'un personnage, leurs points rendus, sans vider le reste
 * de l'arbre. Vigueur de Thor : réunie à la Rage de Módi le 18/12/2026. Tir du hors-la-loi : build archer du
 * Rogue retiré le 19/12/2026.
 */
export const REMOVED_SKILLS: ReadonlySet<SkillId> = new Set(["thor_vigor", "outlaw_shot"]);
export const SKILLS_BY_ID: ReadonlyMap<SkillId, SkillDef> = new Map(SKILLS.map((s) => [s.id, s]));

/** Informations publiques des compétences (envoyées dans `welcome`). */
export function skillInfos(): SkillInfo[] {
  return SKILLS.map((s) => {
    const info: SkillInfo = {
      id: s.id,
      name: s.name,
      tree: s.tree,
      target: s.chained ? "passive" : s.target,
      maxLevel: s.maxLevel,
      requires: s.requires,
      levels: s.levels.map((l) => {
        const out: SkillLevelInfo = {
          description: l.description,
          range: l.range,
          cooldownMs: l.cooldownMs,
          castMs: l.castMs,
          afterCastMs: l.afterCastMs,
        };
        if (l.area) out.area = l.area;
        return out;
      }),
    };
    if (s.element) info.element = s.element;
    if (s.damage) info.damage = s.damage;
    if (s.basic) info.basic = true;
    if (s.support) info.support = true;
    if (s.trap) info.trap = true;
    return info;
  });
}

/** Compétences d'un arbre. */
export function treeSkills(tree: Job): SkillDef[] {
  return SKILLS.filter((s) => s.tree === tree);
}

/** Arbre (`base` ou `evolution`) d'une compétence pour la classe `job`, ou `null` si elle n'en fait pas partie. */
export function treeOf(skill: SkillDef, job: Job): SkillTree | null {
  if (skill.tree === null) return null;
  if (skill.tree === baseClassOf(job)) return "base";
  if (isEvolution(job) && skill.tree === job) return "evolution";
  return null;
}

/** Points d'un arbre : niveau de métier de sa classe − 1 (40 au plus). */
export function treePoints(jobLevel: number): number {
  return Math.max(0, jobLevel - 1);
}

/** Somme des niveaux appris dans un arbre. */
export function spentPoints(levels: Record<SkillId, number>): number {
  let n = 0;
  for (const v of Object.values(levels)) n += v;
  return n;
}

/** Prérequis remplis ? Les niveaux des deux arbres de la classe comptent. */
export function requirementsMet(skill: SkillDef, known: (id: SkillId) => number): boolean {
  return skill.requires.every((r) => known(r.skill) >= r.level);
}

/** Le basique est toujours connu. */
export function isBasic(id: SkillId): boolean {
  return id === BASIC_ATTACK;
}

/** Nombre maximal de compétences dans l'ordre d'auto-combat. */
export { AUTO_SKILL_SLOTS };
