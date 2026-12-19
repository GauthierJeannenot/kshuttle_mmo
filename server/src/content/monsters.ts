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

import type { Element, ElementLevel, MonsterTypeId, Race, Size, StatusAilment } from "../../../shared/protocol.ts";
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
   *   (absent = élément de l'attaque normale du monstre) ; `ailment` : chance d'infliger l'état (avant résistance, durée de base `AILMENT_BASE_MS`) ;
   * - `cloak` : se camoufle jusqu'à sa prochaine attaque ;
   * - `guard` : bloque `blockPct` % des frappes au contact pendant `durationMs` ;
   * - `haste` : +`agi` AGI (donc FLEE) et +`speedPct` % de vitesse pendant `durationMs`.
   *
   * Boss (contrat 2.13) :
   * - `attack` peut viser plus loin (`range`, tuiles), toucher une zone (`area` : rayon autour de la cible ou du
   *   monstre) et être magique (`magic` : MDEF au lieu de DEF ; base de dégâts = ATK du monstre, comme ses frappes) ;
   *   `breaks` : chance de mettre en panne l'arme ou l'armure de la cible (`BREAK_MS`) ;
   * - `summon` : appelle des serviteurs (`MonsterType.escortType`) jusqu'à `count`, si l'escorte en compte `below` au plus ;
   * - `call` : ramène les serviteurs à ses côtés ;
   * - `teleport` : va au hasard dans la zone quand il ne peut pas atteindre sa cible (Ragnarok : « rudeattacked ») ;
   * - `heal` : soin de Ragnarok au niveau `level` ;
   * - `power` : +`atkPct` % d'ATK et +`aspdPct` % de cadence pendant `durationMs` (Puissance, Frénésie) ;
   * - `decrease_agi` : la cible perd `agi` AGI et `speedPct` % de vitesse pendant `durationMs`.
   */
  effect:
    | {
        kind: "attack";
        ratioPct: number;
        hits: number;
        element?: Element;
        ailment?: { id: StatusAilment; chancePct: number };
        magic?: boolean;
        range?: number;
        area?: { radius: number; at: "target" | "self" };
        breaks?: { slot: "weapon" | "armor"; chancePct: number };
      }
    | { kind: "cloak" }
    | { kind: "guard"; blockPct: number; durationMs: number }
    | { kind: "haste"; agi: number; speedPct: number; durationMs: number }
    | { kind: "summon"; count: number; below: number }
    | { kind: "call" }
    | { kind: "teleport" }
    | { kind: "heal"; level: number }
    | { kind: "power"; atkPct: number; aspdPct: number; durationMs: number }
    | { kind: "decrease_agi"; agi: number; speedPct: number; durationMs: number };
  /**
   * Moments où le monstre tente la compétence : en combat (`attack`), en poursuite (`chase`), au repos (`idle`),
   * à son apparition (`spawn`, une fois).
   */
  states: Array<"attack" | "chase" | "idle" | "spawn">;
  /** Seulement sous ce pourcentage de ses PV (Ragnarok : « myhpltmaxrate »). */
  hpBelowPct?: number;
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
  /** Boss : immunités aux effets d'état (contrat 2.12). */
  boss: boolean;
  /** Boss de zone façon MVP (contrat 2.13) : récompense au groupe vainqueur et au MVP. */
  mvp: boolean;
  /** Serviteur (contrat 2.13) : n'apparaît qu'en escorte d'un boss, ne rapporte rien. */
  escort: boolean;
  /** Type des serviteurs que le boss appelle (`summon`). */
  escortType?: MonsterTypeId;
  /** XP MVP de la fiche (Ragnarok : moitié de l'XP de base), au MVP seulement. */
  mvpXp: number;
  ai: MonsterAi;
  skills: MonsterSkill[];
  /** XP de base de la fiche, donnée au joueur qui l'a attribué (avant l'écart de niveau). */
  xp: number;
  /** XP de métier de la fiche (JobExp), pour le niveau de métier (contrat 2.11). */
  jobXp: number;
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
  /** Boss : délai aléatoire ajouté à `respawnDelay`, de 0 à cette valeur, en secondes (Ragnarok). */
  respawnSpread: number;
}

/** Fiche brute de Ragnarok (noms de champs de la base de référence) et réglages propres. */
interface RagnarokEntry {
  id: MonsterTypeId;
  name: string;
  model: string;
  level: number;
  hp: number;
  baseExp: number;
  jobExp: number;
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
  mvp?: boolean;
  escort?: boolean;
  escortType?: MonsterTypeId;
  mvpExp?: number;
  ai: MonsterAi;
  skills?: MonsterSkill[];
  respawnDelay: number;
  respawnSpread?: number;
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
    mvp: e.mvp ?? false,
    escort: e.escort ?? false,
    ...(e.escortType ? { escortType: e.escortType } : {}),
    mvpXp: e.mvpExp ?? 0,
    ai: e.ai,
    skills: e.skills ?? [],
    xp: e.baseExp,
    jobXp: e.jobExp,
    walkSpeedMs: e.walkSpeed,
    attackDelayMs: e.attackDelay,
    speed: e.ai.immobile ? 0 : Math.round(((PLAYER_SPEED * RO_PLAYER_WALK_MS) / e.walkSpeed) * 100) / 100,
    attackRange: e.attackRange <= 1 ? MELEE_RANGE : toTiles(e.attackRange),
    viewRange: toTiles(e.skillRange),
    chaseRange: toTiles(e.chaseRange),
    attackCooldown: e.attackDelay / 1000,
    respawnDelay: e.respawnDelay,
    respawnSpread: e.respawnSpread ?? 0,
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
 * avant résistance. L'état lui-même est appliqué par le moteur d'états du contrat 2.12.
 */
function ailmentAttack(id: string, ailment: StatusAilment, lv: number, ratePermil: number, castMs: number): MonsterSkill {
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
    jobExp: 1,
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
    // Larve pâle qui ronge les racines du Bois de Fer, à l'image de Níðhöggr sous Yggdrasil.
    id: "root_grub",
    name: "Larve des racines",
    model: "Fabre",
    level: 2,
    hp: 63,
    baseExp: 3,
    jobExp: 2,
    attack: 8,
    attack2: 11,
    agi: 2,
    vit: 4,
    int: 0,
    dex: 7,
    luk: 5,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "small",
    race: "insect",
    element: "earth",
    elementLevel: 1,
    walkSpeed: 400,
    attackDelay: 1672,
    ai: AI.passive,
    // Métamorphose en chrysalide (NPC_METAMORPHOSIS) et détection des cachés non reprises : pas de modèle de chrysalide.
    skills: [elementalAttack("earth", 1, 200)],
    respawnDelay: 10,
  },
  {
    // Lièvre blanc qui court sous la lune ; on dit qu'il suit le char de Máni.
    id: "mani_hare",
    name: "Lièvre de Máni",
    model: "Lunatic",
    level: 3,
    hp: 60,
    baseExp: 6,
    jobExp: 2,
    attack: 9,
    attack2: 12,
    magicDefense: 20,
    agi: 3,
    vit: 3,
    int: 10,
    dex: 8,
    luk: 60,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "small",
    race: "brute",
    element: "neutral",
    elementLevel: 3,
    walkSpeed: 200,
    attackDelay: 1456,
    ai: AI.passive,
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
    jobExp: 12,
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
    jobExp: 16,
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
    jobExp: 40,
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
    jobExp: 33,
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
    skills: [ailmentAttack("mob_envenom", "poison", 1, 50, 800), elementalAttack("undead", 1, 200)],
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
    jobExp: 71,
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
    // Nain chassé des forges : la braise de son marteau ne s'est jamais éteinte, il frappe tout intrus.
    id: "fallen_dvergr",
    name: "Dvergr déchu",
    model: "Zerom",
    level: 23,
    hp: 1109,
    baseExp: 240,
    jobExp: 149,
    attack: 127,
    attack2: 155,
    magicDefense: 10,
    agi: 23,
    vit: 23,
    int: 5,
    dex: 42,
    luk: 0,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "medium",
    race: "demihuman",
    element: "fire",
    elementLevel: 1,
    walkSpeed: 200,
    attackDelay: 1780,
    ai: AI.aggressive,
    skills: [elementalAttack("fire", 3, 50, 500)],
    respawnDelay: 14,
  },
  {
    // Troll des cavernes : une montagne de poils et de PV ; il s'emporte quand on lance un sort près de lui.
    id: "cave_troll",
    name: "Troll des cavernes",
    model: "Savage",
    level: 26,
    hp: 2092,
    baseExp: 521,
    jobExp: 248,
    attack: 120,
    attack2: 150,
    defense: 10,
    magicDefense: 5,
    agi: 26,
    vit: 54,
    int: 10,
    dex: 37,
    luk: 15,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "large",
    race: "brute",
    element: "earth",
    elementLevel: 2,
    walkSpeed: 150,
    attackDelay: 1960,
    ai: AI.passiveCastSensor,
    skills: [
      // Accélération de niveau 1 : +3 AGI et +25 % de vitesse pendant 60 s.
      { id: "mob_haste", effect: { kind: "haste", agi: 3, speedPct: 25, durationMs: 60_000 }, states: ["chase"], ratePermil: 50, delayMs: 60_000, castMs: 700 },
      elementalAttack("earth", 3, 50, 500),
    ],
    respawnDelay: 16,
  },
  {
    // Wyrmeau des abîmes : jeune serpent des profondeurs, dont la morsure empoisonne.
    id: "abyss_wyrmling",
    name: "Wyrmeau des abîmes",
    model: "Anacondaq",
    level: 23,
    hp: 1109,
    baseExp: 300,
    jobExp: 149,
    attack: 124,
    attack2: 157,
    agi: 23,
    vit: 28,
    int: 10,
    dex: 36,
    luk: 5,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "medium",
    race: "brute",
    element: "poison",
    elementLevel: 1,
    walkSpeed: 200,
    attackDelay: 1576,
    ai: AI.passiveCastSensor,
    skills: [ailmentAttack("mob_envenom", "poison", 3, 50, 800), elementalAttack("poison", 1, 200)],
    respawnDelay: 18,
  },
];


// ---------------------------------------------------------------------------
// Boss de zone façon MVP et leurs serviteurs (contrat 2.13)
// ---------------------------------------------------------------------------
//
// Chaque boss reprend un vrai MVP de Ragnarok pre-renewal (compétences, élément, race, taille, vitesses,
// DEF/MDEF en %, attributs au prorata du niveau), ramené au niveau 30. PV et ATK sont réglés pour qu'il faille
// 9 joueurs de niveau 30 et environ 10 minutes (voir `scripts/boss-raid.ts`). Boss et serviteurs sont passifs
// tant qu'on ne les frappe pas (choix de Gauthier, pour les débutants des zones 1 et 2).

/** Boss et serviteurs : passifs, mais suivent leur dernier agresseur au contact (Ragnarok). */
const BOSS_AI: MonsterAi = { aggressive: false, assist: false, immobile: false, castSensor: false, changeTarget: true };

/** Cases de Ragnarok → tuiles. */
const cells = (n: number) => Math.round((n / CELLS_PER_TILE) * 100) / 100;

/** Compétences communes des MVP : appel et ralliement des serviteurs, téléportation, soin au repos. */
function mvpCommon(summonCount: number, summonRate: number, spawnCount: number): MonsterSkill[] {
  const out: MonsterSkill[] = [
    { id: "mob_summon", effect: { kind: "summon", count: summonCount, below: 3 }, states: ["attack", "idle"], ratePermil: summonRate, delayMs: 10_000, castMs: 700 },
    { id: "mob_call", effect: { kind: "call" }, states: ["attack", "idle"], ratePermil: 1000, delayMs: 30_000, castMs: 0 },
    { id: "mob_teleport", effect: { kind: "teleport" }, states: ["chase"], ratePermil: 1000, delayMs: 5_000, castMs: 0 },
    { id: "mob_heal", effect: { kind: "heal", level: 11 }, states: ["idle"], hpBelowPct: 50, ratePermil: 1000, delayMs: 10_000, castMs: 0 },
  ];
  if (spawnCount > 0) out.push({ id: "mob_summon", effect: { kind: "summon", count: spawnCount, below: 99 }, states: ["spawn"], ratePermil: 1000, delayMs: 0, castMs: 0 });
  return out;
}

const BOSS_ENTRIES: RagnarokEntry[] = [
  {
    // Tigre de braise du Bois de Fer : le feu court dans ses rayures, ses ours le gardent.
    id: "eldklo",
    name: "Eldkló",
    model: "Eddga",
    level: 30,
    hp: 660000,
    baseExp: 3227,
    jobExp: 1526,
    mvpExp: 1613,
    attack: 30,
    attack2: 38,
    defense: 15,
    magicDefense: 15,
    str: 36,
    agi: 32,
    vit: 39,
    int: 30,
    dex: 42,
    luk: 39,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "large",
    race: "brute",
    element: "fire",
    elementLevel: 1,
    walkSpeed: 300,
    attackDelay: 872,
    boss: true,
    mvp: true,
    escortType: "ember_bear",
    ai: BOSS_AI,
    skills: [
      ...mvpCommon(8, 1000, 5),
      { id: "mob_power_up", effect: { kind: "power", atkPct: 100, aspdPct: 0, durationMs: 60_000 }, states: ["attack"], hpBelowPct: 30, ratePermil: 1000, delayMs: 30_000, castMs: 0 },
      { id: "mob_magnum_break", effect: { kind: "attack", ratioPct: 300, hits: 1, element: "fire", area: { radius: cells(2), at: "self" } }, states: ["attack"], ratePermil: 300, delayMs: 2_000, castMs: 0 },
      { id: "mob_bleeding", effect: { kind: "attack", ratioPct: 100, hits: 1, ailment: { id: "bleeding", chancePct: 50 } }, states: ["attack"], ratePermil: 200, delayMs: 3_000, castMs: 0 },
      { id: "mob_demonstration", effect: { kind: "attack", ratioPct: 200, hits: 1, element: "fire", range: cells(9), area: { radius: cells(2), at: "target" } }, states: ["attack", "chase"], ratePermil: 200, delayMs: 2_000, castMs: 0 },
      { id: "mob_fireball", effect: { kind: "attack", ratioPct: 170, hits: 1, element: "fire", magic: true, range: cells(9), area: { radius: cells(2), at: "target" } }, states: ["chase"], ratePermil: 400, delayMs: 1_000, castMs: 0 },
    ],
    respawnDelay: 7200,
    respawnSpread: 600,
  },
  {
    // Hati, le loup qui chasse la lune : son souffle gèle la lande, ses louveteaux le suivent.
    id: "hati",
    name: "Hati",
    model: "Hatii",
    level: 30,
    hp: 210000,
    baseExp: 4075,
    jobExp: 1812,
    mvpExp: 2037,
    attack: 18,
    attack2: 20,
    defense: 40,
    magicDefense: 45,
    str: 35,
    agi: 52,
    vit: 34,
    int: 27,
    dex: 39,
    luk: 25,
    attackRange: 3,
    skillRange: 10,
    chaseRange: 12,
    size: "large",
    race: "brute",
    element: "water",
    elementLevel: 4,
    walkSpeed: 400,
    attackDelay: 608,
    boss: true,
    mvp: true,
    escortType: "frost_whelp",
    ai: BOSS_AI,
    skills: [
      ...mvpCommon(5, 1000, 0),
      { id: "mob_agi_up", effect: { kind: "haste", agi: 20, speedPct: 25, durationMs: 60_000 }, states: ["attack"], hpBelowPct: 30, ratePermil: 1000, delayMs: 30_000, castMs: 0 },
      { id: "mob_wide_freeze", effect: { kind: "attack", ratioPct: 100, hits: 1, element: "water", magic: true, area: { radius: cells(5), at: "self" }, ailment: { id: "freeze", chancePct: 50 } }, states: ["attack", "chase"], ratePermil: 1000, delayMs: 20_000, castMs: 1000 },
      { id: "mob_weapon_break", effect: { kind: "attack", ratioPct: 100, hits: 1, breaks: { slot: "weapon", chancePct: 10 } }, states: ["attack"], ratePermil: 50, delayMs: 30_000, castMs: 0 },
      { id: "mob_storm_gust", effect: { kind: "attack", ratioPct: 500, hits: 3, element: "water", magic: true, range: cells(9), area: { radius: cells(4), at: "target" }, ailment: { id: "freeze", chancePct: 65 } }, states: ["attack", "chase"], ratePermil: 200, delayMs: 5_000, castMs: 0 },
      { id: "mob_decrease_agi", effect: { kind: "decrease_agi", agi: 12, speedPct: 25, durationMs: 60_000 }, states: ["chase"], ratePermil: 200, delayMs: 300_000, castMs: 0 },
      { id: "mob_guided_attack", effect: { kind: "attack", ratioPct: 100, hits: 1 }, states: ["attack"], ratePermil: 50, delayMs: 20_000, castMs: 0 },
      { id: "mob_water_attack", effect: { kind: "attack", ratioPct: 500, hits: 1, element: "water" }, states: ["attack"], ratePermil: 200, delayMs: 5_000, castMs: 0 },
    ],
    respawnDelay: 7200,
    respawnSpread: 600,
  },
  {
    // Brokkr, roi des dvergar déchus : ses gardes accourent, sa lance perce les armures.
    id: "brokkr",
    name: "Brokkr",
    model: "Orc Hero",
    level: 30,
    hp: 420000,
    baseExp: 4653,
    jobExp: 2552,
    mvpExp: 2326,
    attack: 20,
    attack2: 23,
    defense: 40,
    magicDefense: 45,
    agi: 35,
    vit: 12,
    int: 27,
    dex: 41,
    luk: 35,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "large",
    race: "demihuman",
    element: "earth",
    elementLevel: 2,
    walkSpeed: 150,
    attackDelay: 1678,
    boss: true,
    mvp: true,
    escortType: "brokkr_guard",
    ai: BOSS_AI,
    skills: [
      ...mvpCommon(8, 1000, 0),
      { id: "mob_power_up", effect: { kind: "power", atkPct: 100, aspdPct: 0, durationMs: 60_000 }, states: ["attack"], hpBelowPct: 30, ratePermil: 1000, delayMs: 120_000, castMs: 0 },
      { id: "mob_two_hand_quicken", effect: { kind: "power", atkPct: 0, aspdPct: 30, durationMs: 120_000 }, states: ["attack"], hpBelowPct: 30, ratePermil: 1000, delayMs: 120_000, castMs: 0 },
      { id: "mob_auto_guard", effect: { kind: "guard", blockPct: 30, durationMs: 300_000 }, states: ["attack"], ratePermil: 200, delayMs: 300_000, castMs: 0 },
      { id: "mob_armor_break", effect: { kind: "attack", ratioPct: 100, hits: 1, breaks: { slot: "armor", chancePct: 10 } }, states: ["attack", "chase"], ratePermil: 200, delayMs: 300_000, castMs: 500 },
      { id: "mob_spiral_pierce", effect: { kind: "attack", ratioPct: 350, hits: 1 }, states: ["attack"], ratePermil: 150, delayMs: 10_000, castMs: 1000 },
      { id: "mob_thunderstorm", effect: { kind: "attack", ratioPct: 80, hits: 10, element: "wind", magic: true, range: cells(9), area: { radius: cells(2), at: "target" } }, states: ["attack"], ratePermil: 200, delayMs: 5_000, castMs: 1500 },
      { id: "mob_ground_attack", effect: { kind: "attack", ratioPct: 500, hits: 1, element: "earth", area: { radius: cells(1), at: "target" } }, states: ["attack"], ratePermil: 200, delayMs: 5_000, castMs: 0 },
      { id: "mob_guided_attack", effect: { kind: "attack", ratioPct: 100, hits: 1 }, states: ["attack"], ratePermil: 50, delayMs: 20_000, castMs: 0 },
      { id: "mob_decrease_agi", effect: { kind: "decrease_agi", agi: 12, speedPct: 25, durationMs: 60_000 }, states: ["chase"], ratePermil: 200, delayMs: 300_000, castMs: 0 },
    ],
    respawnDelay: 3600,
    respawnSpread: 600,
  },

  // --- Serviteurs : fiches recalées au même rapport que leur maître ---------
  {
    // Ours roux du Bois de Fer, garde d'Eldkló.
    id: "ember_bear",
    name: "Ours de braise",
    model: "Bigfoot",
    level: 12,
    hp: 411,
    baseExp: 0,
    jobExp: 0,
    attack: 17,
    attack2: 19,
    defense: 10,
    agi: 12,
    vit: 26,
    int: 7,
    dex: 10,
    luk: 12,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "large",
    race: "brute",
    element: "earth",
    elementLevel: 1,
    walkSpeed: 300,
    attackDelay: 1260,
    escort: true,
    ai: BOSS_AI,
    respawnDelay: 0,
  },
  {
    // Louveteau de givre, de la portée de Hati.
    id: "frost_whelp",
    name: "Louveteau de givre",
    model: "Baby Hatii",
    level: 25,
    hp: 2651,
    baseExp: 0,
    jobExp: 0,
    attack: 37,
    attack2: 64,
    defense: 34,
    magicDefense: 13,
    str: 18,
    agi: 12,
    vit: 23,
    int: 23,
    dex: 35,
    luk: 12,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "medium",
    race: "brute",
    element: "water",
    elementLevel: 2,
    walkSpeed: 450,
    attackDelay: 879,
    escort: true,
    ai: BOSS_AI,
    respawnDelay: 0,
  },
  {
    // Garde de Brokkr : dvergr déchu en armure de forge, la hache encore rouge.
    id: "brokkr_guard",
    name: "Garde de Brokkr",
    model: "High Orc",
    level: 20,
    hp: 749,
    baseExp: 0,
    jobExp: 0,
    attack: 19,
    attack2: 23,
    defense: 15,
    magicDefense: 5,
    str: 21,
    agi: 18,
    vit: 21,
    int: 13,
    dex: 32,
    luk: 15,
    attackRange: 1,
    skillRange: 10,
    chaseRange: 12,
    size: "large",
    race: "demihuman",
    element: "fire",
    elementLevel: 2,
    walkSpeed: 150,
    attackDelay: 1500,
    escort: true,
    ai: BOSS_AI,
    skills: [
      elementalAttack("fire", 2, 50, 500),
      { id: "mob_guided_attack", effect: { kind: "attack", ratioPct: 100, hits: 1 }, states: ["attack"], ratePermil: 50, delayMs: 20_000, castMs: 1000 },
    ],
    respawnDelay: 0,
  },
];

export const MONSTER_TYPES: MonsterType[] = [...ENTRIES, ...BOSS_ENTRIES].map(fromRagnarok);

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
