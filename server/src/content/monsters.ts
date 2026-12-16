/**
 * Types de monstres. Chacun reprend la fiche brute d'un monstre modèle de Ragnarok Online pre-renewal
 * (référence : base de l'émulateur rAthena, gardée hors du dépôt) : niveau, PV, attaque, défenses,
 * attributs, vitesses, élément, race, taille, comportement et XP. Seuls les noms et les textes sont à nous.
 *
 * Ajouter un type = ajouter une entrée ici, une table de butin (`loot.ts`) et des points d'apparition
 * dans une zone.
 *
 * Échelle : nos joueurs marchent à `PLAYER_SPEED` (4) tuiles/s, ceux de Ragnarok à 150 ms par case.
 * On garde les rapports : 1 tuile = `CELLS_PER_TILE` cases (décision du contrat 2.8).
 */

import type { Element, ElementLevel, MonsterTypeId, Race, Size } from "../../../shared/protocol.ts";
import { PLAYER_SPEED } from "../../../shared/simulation.ts";
import { computeMonsterStats, type Attributes, type MonsterStats } from "../combat/stats.ts";

/** Durée d'un pas de joueur dans Ragnarok, en ms par case (vitesse de base). */
const RO_PLAYER_WALK_MS = 150;
/** Cases de Ragnarok par tuile : 4 tuiles/s chez nous valent 1000/150 cases/s. */
export const CELLS_PER_TILE = 1000 / RO_PLAYER_WALK_MS / PLAYER_SPEED;
/** Portée d'une frappe au contact (1 case dans Ragnarok), entre centres, en tuiles. */
export const MELEE_RANGE = 1.3;

/** Comportement d'un monstre (modes de Ragnarok repris ; « ramasseur » et émotions non repris). */
export interface MonsterAi {
  /** Attaque à vue le joueur le plus proche (sinon ne riposte que si on le frappe). */
  aggressive: boolean;
  /** Vient aider un congénère du même type frappé à portée de vue. */
  assist: boolean;
  /** Ne se déplace jamais. */
  immobile: boolean;
  /** Se jette sur un joueur qui lance une compétence à portée de vue. */
  castSensor: boolean;
  /** Change de cible pour le dernier joueur qui l'a frappé au contact. */
  changeTarget: boolean;
}

/** Compétence de monstre, reprise de la base de compétences de monstres de Ragnarok. */
export interface MonsterSkill {
  /** Identifiant affiché (voir `MONSTER_SKILL_NAMES`), préfixé `mob_`. */
  id: string;
  /**
   * Effet :
   * - `attack` : frappe physique à `ratioPct` % de l'attaque, `hits` fois, de l'élément `element`
   *   (absent = élément de l'attaque normale du monstre) ; `ailment` posé par le contrat 2.11 ;
   * - `cloak` : se camoufle jusqu'à sa prochaine attaque ;
   * - `guard` : bloque `blockPct` % des frappes au contact pendant `durationMs`.
   */
  effect:
    | { kind: "attack"; ratioPct: number; hits: number; element?: Element; ailment?: { id: string; chancePct: number } }
    | { kind: "cloak" }
    | { kind: "guard"; blockPct: number; durationMs: number };
  /** Moments où le monstre tente la compétence : en combat (`attack`), en poursuite (`chase`), au repos (`idle`). */
  states: Array<"attack" | "chase" | "idle">;
  /** Chance de déclenchement à chaque tentative, en ‰ (10000 = 100 % dans Ragnarok → 1000 ici). */
  ratePermil: number;
  /** Délai minimal avant de retenter la compétence, en ms. */
  delayMs: number;
  /** Durée d'incantation, en ms (0 = instantané). */
  castMs: number;
}

export interface MonsterType {
  id: MonsterTypeId;
  name: string;
  /** Monstre de Ragnarok dont la fiche est reprise (référence interne, jamais affichée). */
  model: string;
  level: number;
  maxHp: number;
  /** Attaque de Ragnarok : aléa entre `atkMin` et `atkMax`. */
  atkMin: number;
  atkMax: number;
  /** DEF et MDEF dures, en %. */
  def: number;
  mdef: number;
  /** FOR, AGI, VIT, INT, DEX, CHA de la fiche (0 si absents). */
  attributes: Attributes;
  element: Element;
  elementLevel: ElementLevel;
  race: Race;
  size: Size;
  /** Boss : immunités aux effets d'état (contrat 2.11). */
  boss: boolean;
  ai: MonsterAi;
  skills: MonsterSkill[];
  /** XP de base de la fiche, donnée au joueur qui l'a attribué (avant l'écart de niveau). */
  xp: number;
  /** Durée d'un pas, en ms par case (fiche brute). */
  walkSpeedMs: number;
  /** Délai entre deux attaques normales, en ms (fiche brute). */
  attackDelayMs: number;

  // --- Valeurs dérivées à notre échelle (voir `fromRagnarok`) ---------------
  /** Vitesse en tuiles par seconde. */
  speed: number;
  /** Portée de frappe, entre centres, en tuiles. */
  attackRange: number;
  /** Portée de vue (agressivité, entraide), en tuiles. */
  viewRange: number;
  /** Au-delà de cette distance à sa cible, le monstre abandonne la poursuite, en tuiles. */
  chaseRange: number;
  /** Temps entre deux frappes, en secondes. */
  attackCooldown: number;
  /** Délai de réapparition après la mort, en secondes (réglé par nous, Ragnarok le règle par carte). */
  respawnDelay: number;
}

/** Fiche brute de Ragnarok (noms de champs de la base de référence) et réglages propres. */
interface RagnarokEntry {
  id: MonsterTypeId;
  name: string;
  model: string;
  level: number;
  hp: number;
  baseExp: number;
  attack: number;
  attack2: number;
  defense?: number;
  magicDefense?: number;
  str?: number;
  agi?: number;
  vit?: number;
  int?: number;
  dex?: number;
  luk?: number;
  /** Portées en cases. */
  attackRange: number;
  skillRange: number;
  chaseRange: number;
  size: Size;
  race: Race;
  element: Element;
  elementLevel: ElementLevel;
  walkSpeed: number;
  attackDelay: number;
  boss?: boolean;
  ai: MonsterAi;
  skills?: MonsterSkill[];
  respawnDelay: number;
}

function fromRagnarok(e: RagnarokEntry): MonsterType {
  const toTiles = (cells: number) => Math.round((cells / CELLS_PER_TILE) * 100) / 100;
  return {
    id: e.id,
    name: e.name,
    model: e.model,
    level: e.level,
    maxHp: e.hp,
    atkMin: e.attack,
    atkMax: e.attack2,
    def: e.defense ?? 0,
    mdef: e.magicDefense ?? 0,
    attributes: { str: e.str ?? 0, agi: e.agi ?? 0, vit: e.vit ?? 0, int: e.int ?? 0, dex: e.dex ?? 0, luk: e.luk ?? 0 },
    element: e.element,
    elementLevel: e.elementLevel,
    race: e.race,
    size: e.size,
    boss: e.boss ?? false,
    ai: e.ai,
    skills: e.skills ?? [],
    xp: e.baseExp,
    walkSpeedMs: e.walkSpeed,
    attackDelayMs: e.attackDelay,
    speed: e.ai.immobile ? 0 : Math.round(((PLAYER_SPEED * RO_PLAYER_WALK_MS) / e.walkSpeed) * 100) / 100,
    attackRange: e.attackRange <= 1 ? MELEE_RANGE : toTiles(e.attackRange),
    viewRange: toTiles(e.skillRange),
    chaseRange: toTiles(e.chaseRange),
    attackCooldown: e.attackDelay / 1000,
    respawnDelay: e.respawnDelay,
  };
}

/** Comportements de Ragnarok utilisés ici (numéros de la base de référence). */
const AI = {
  /** 01 et 02 : passif (02 ramasse le butin, non repris). */
  passive: { aggressive: false, assist: false, immobile: false, castSensor: false, changeTarget: false },
  /** 03 : passif, entraide, change de cible. 07 : idem et ramasseur (non repris). */
  passiveAssist: { aggressive: false, assist: true, immobile: false, castSensor: false, changeTarget: true },
  /** 04 : agressif, change de cible. */
  aggressive: { aggressive: true, assist: false, immobile: false, castSensor: false, changeTarget: true },
  /** 10 : agressif, immobile. */
  aggressiveImmobile: { aggressive: true, assist: false, immobile: true, castSensor: false, changeTarget: false },
  /** 17 : passif, sensible aux incantations. */
  passiveCastSensor: { aggressive: false, assist: false, immobile: false, castSensor: true, changeTarget: false },
} satisfies Record<string, MonsterAi>;

/** Frappe élémentaire de monstre (niveau `lv` : 100 % + 100 % par niveau au-delà du premier). */
function elementalAttack(element: Element, lv: number, ratePermil: number, castMs = 0): MonsterSkill {
  return {
    id: `mob_${element}_attack`,
    effect: { kind: "attack", ratioPct: 100 * lv, hits: 1, element },
    states: ["attack"],
    ratePermil,
    delayMs: 5000,
    castMs,
  };
}

/**
 * Frappe qui inflige un état (poison, étourdissement, silence), chance de Ragnarok 50 % + 10 % par niveau
 * avant résistance. L'état lui-même est appliqué par le moteur d'états du contrat 2.11.
 */
function ailmentAttack(id: string, ailment: string, lv: number, ratePermil: number, castMs: number): MonsterSkill {
  return {
    id,
    effect: { kind: "attack", ratioPct: 100 * lv, hits: 1, ailment: { id: ailment, chancePct: 50 + 10 * lv } },
    states: ["attack"],
    ratePermil,
    delayMs: 5000,
    castMs,
  };
}

const ENTRIES: RagnarokEntry[] = [
  // --- Járnviðr, le Bois de Fer (niveaux 1 à 10) ---------------------------
  {
    // Petit esprit de la forêt fait de mousse et de rosée, qui veille sur les racines.
    id: "moss_wight",
    name: "Vættelin des mousses",
    model: "Poring",
    level: 1,
    hp: 50,
    baseExp: 2,
    attack: 7,
    attack2: 10,
    magicDefense: 5,
    int: 0,
    dex: 6,
    luk: 30,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "medium",
    race: "plant",
    element: "water",
    elementLevel: 1,
    walkSpeed: 400,
    attackDelay: 1872,
    ai: AI.passive,
    skills: [elementalAttack("water", 1, 200)],
    respawnDelay: 10,
  },
  {
    // Marcassin au pelage pris dans le givre, rôdeur des clairières froides.
    id: "rime_boar",
    name: "Grisgivre",
    model: "Savage Babe",
    level: 7,
    hp: 182,
    baseExp: 14,
    attack: 20,
    attack2: 25,
    agi: 7,
    vit: 14,
    int: 5,
    dex: 12,
    luk: 35,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "small",
    race: "brute",
    element: "earth",
    elementLevel: 1,
    walkSpeed: 400,
    attackDelay: 1624,
    ai: AI.passive,
    skills: [elementalAttack("earth", 1, 200)],
    respawnDelay: 12,
  },
  {
    // Louveteau au poil de fer, descendant des meutes du Bois de Fer : la meute défend les siens.
    id: "iron_wolf",
    name: "Louve de Járnviðr",
    model: "Baby Desert Wolf",
    level: 9,
    hp: 164,
    baseExp: 20,
    attack: 30,
    attack2: 36,
    agi: 9,
    vit: 9,
    int: 5,
    dex: 21,
    luk: 40,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "small",
    race: "brute",
    element: "fire",
    elementLevel: 1,
    walkSpeed: 300,
    attackDelay: 1600,
    ai: AI.passiveAssist,
    skills: [elementalAttack("fire", 1, 200)],
    respawnDelay: 14,
  },

  // --- Hrímheiðr, la Lande de givre (niveaux 10 à 20) ---------------------
  {
    // Feu-follet des tourbières gelées : enraciné dans la glace, il frappe de loin d'un éclat de froid.
    id: "myrljos",
    name: "Mýrljós",
    model: "Hydra",
    level: 14,
    hp: 660,
    baseExp: 59,
    attack: 22,
    attack2: 28,
    magicDefense: 40,
    agi: 14,
    vit: 14,
    int: 0,
    dex: 40,
    luk: 2,
    attackRange: 7,
    skillRange: 10,
    chaseRange: 12,
    size: "small",
    race: "plant",
    element: "water",
    elementLevel: 2,
    walkSpeed: 1000,
    attackDelay: 800,
    ai: AI.aggressiveImmobile,
    skills: [elementalAttack("water", 2, 50, 500)],
    respawnDelay: 12,
  },
  {
    // Mort qui garde son tertre de pierres : lent, il marche sur tout vivant qui approche.
    id: "cairn_haugbui",
    name: "Haugbúi du cairn",
    model: "Zombie",
    level: 15,
    hp: 534,
    baseExp: 50,
    attack: 67,
    attack2: 79,
    magicDefense: 10,
    agi: 8,
    vit: 7,
    int: 0,
    dex: 15,
    luk: 0,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "medium",
    race: "undead",
    element: "undead",
    elementLevel: 1,
    walkSpeed: 400,
    attackDelay: 2612,
    ai: AI.aggressive,
    skills: [ailmentAttack("mob_poison_attack", "poison", 1, 50, 800), elementalAttack("undead", 1, 200)],
    respawnDelay: 14,
  },
  {
    // Enfant du givre né des vents de la lande : rapide, il vole au secours des siens.
    id: "hrimkind",
    name: "Hrímkind",
    model: "Steel Chonchon",
    level: 17,
    hp: 530,
    baseExp: 109,
    attack: 54,
    attack2: 65,
    defense: 15,
    agi: 43,
    vit: 17,
    int: 5,
    dex: 33,
    luk: 10,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "small",
    race: "insect",
    element: "wind",
    elementLevel: 1,
    walkSpeed: 150,
    attackDelay: 1076,
    ai: AI.passiveAssist,
    skills: [ailmentAttack("mob_silence_attack", "silence", 2, 50, 700), elementalAttack("wind", 1, 200)],
    respawnDelay: 14,
  },

  // --- Niðafjöll, les Monts sombres (niveaux 20 à 30) ---------------------
  {
    // Nain chassé des forges, armuré de fer noir, qui frappe tout intrus.
    id: "fallen_dvergr",
    name: "Dvergr déchu",
    model: "Orc Warrior",
    level: 24,
    hp: 1400,
    baseExp: 408,
    attack: 104,
    attack2: 126,
    defense: 10,
    magicDefense: 5,
    agi: 24,
    vit: 48,
    int: 25,
    dex: 34,
    luk: 10,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "medium",
    race: "demihuman",
    element: "earth",
    elementLevel: 1,
    walkSpeed: 200,
    attackDelay: 1864,
    ai: AI.aggressive,
    skills: [elementalAttack("earth", 2, 50, 500)],
    respawnDelay: 14,
  },
  {
    // Troll des cavernes à moitié changé en pierre : une montagne de PV, des coups qui assomment.
    id: "cave_troll",
    name: "Troll des cavernes",
    model: "Golem",
    level: 25,
    hp: 3900,
    baseExp: 465,
    attack: 175,
    attack2: 187,
    defense: 40,
    agi: 15,
    vit: 25,
    int: 0,
    dex: 15,
    luk: 0,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "large",
    race: "formless",
    element: "neutral",
    elementLevel: 3,
    walkSpeed: 300,
    attackDelay: 1608,
    ai: AI.passiveCastSensor,
    skills: [
      ailmentAttack("mob_stun_attack", "stun", 3, 50, 1500),
      {
        id: "mob_guard",
        // Garde de niveau 2 : 10 % des frappes au contact bloquées pendant 5 min.
        effect: { kind: "guard", blockPct: 10, durationMs: 300_000 },
        states: ["attack", "chase"],
        ratePermil: 50,
        delayMs: 300_000,
        castMs: 0,
      },
    ],
    respawnDelay: 16,
  },
  {
    // Jeune wyrm des abîmes, lézard de braise à collerette : il se fond dans l'ombre des roches et frappe en rafale.
    id: "abyss_wyrmling",
    name: "Wyrmeau des abîmes",
    model: "Frilldora",
    level: 30,
    hp: 2023,
    baseExp: 529,
    attack: 200,
    attack2: 239,
    magicDefense: 10,
    str: 35,
    agi: 30,
    vit: 38,
    int: 15,
    dex: 53,
    luk: 30,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "medium",
    race: "brute",
    element: "fire",
    elementLevel: 1,
    walkSpeed: 300,
    attackDelay: 1540,
    ai: AI.aggressive,
    skills: [
      { id: "mob_cloak", effect: { kind: "cloak" }, states: ["attack", "chase", "idle"], ratePermil: 200, delayMs: 5000, castMs: 200 },
      { id: "mob_combo_attack", effect: { kind: "attack", ratioPct: 100, hits: 2 }, states: ["attack"], ratePermil: 50, delayMs: 5000, castMs: 700 },
      elementalAttack("fire", 1, 200),
    ],
    respawnDelay: 18,
  },
];

export const MONSTER_TYPES: MonsterType[] = ENTRIES.map(fromRagnarok);

export const MONSTER_TYPES_BY_ID: ReadonlyMap<MonsterTypeId, MonsterType> = new Map(
  MONSTER_TYPES.map((m) => [m.id, m]),
);

const STATS_CACHE = new Map<MonsterTypeId, MonsterStats>();

/** Stats de combat d'un type de monstre (HIT, FLEE, DEF et MDEF douces dérivées de sa fiche, contrat 2.7). */
export function monsterStats(type: MonsterType): MonsterStats {
  const cached = STATS_CACHE.get(type.id);
  if (cached) return cached;
  const stats = computeMonsterStats(type);
  STATS_CACHE.set(type.id, stats);
  return stats;
}
