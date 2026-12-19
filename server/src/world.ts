/**
 * Simulation qui fait autorité pour une zone.
 *
 * Indépendante du réseau : la passerelle lui transmet les intentions des joueurs, appelle
 * `step()` à chaque tick, puis lit `snapshot()`, vide les événements de zone
 * (`drainEvents`) et les messages privés (`drainOutbox`), et envoie `self` / `inventory`
 * aux joueurs marqués comme modifiés. Cela la rend testable sans WebSocket.
 *
 * Ordre d'un tick, pour chaque joueur vivant :
 * 1. consommer UN `move` de sa file (acquitté même mort ou nul) ;
 * 2. si aucun `move` non nul ne vient d'être appliqué : suivre le chemin de `move_to`,
 *    sinon jouer l'auto-combat s'il est actif et que le joueur n'est pas en déplacement
 *    manuel (un `move` nul le relance aussitôt, une file vide après `autoResumeTicks`).
 * Puis les monstres agissent.
 */

import {
  AUTO_SKILL_SLOTS,
  SUPPORT_SKILL_SLOTS,
  BASIC_ATTACK,
  EFFECT_TICK_MS,
  EVOLUTION_BASE,
  JOBS,
  jobXpToNext,
  LIMITS,
  NPC,
  PARTY,
  VENDING,
  POTION_THROW_RANGE,
  HOMUNCULUS,
  type HomunSpecies,
  type HomunState,
  type VendingEntry,
  type VendingState,
  type NpcRole,
  type ItemDefId,
  type AutoCombatConfig,
  type CompanionType,
  type Evolution,
  type Job,
  type SkillTree,
  type EntityId,
  type EntityState,
  type GroundType,
  type EquipSlot,
  type ItemInstance,
  type MonsterTypeId,
  type RejectReason,
  type SelfState,
  type ServerMessage,
  type Attribute,
  type SkillId,
  type StatKey,
  type Vec2,
  REGEN,
  REFINE,
  FORGE_RANKING,
  SMITH_SAFE_REFINE_BONUS,
  SIZE_MODIFIER,
  FORGE_ELEMENT_STONES,
  type Element,
  type Recipe,
  type StatusAilment,
  AILMENT_BASE_MS,
  BOSS_FOCUS_RANGE,
  BREAK_MS,
  type BossStatus,
  type ZoneInfo,
  TRAPS,
  BONUS_HOUR,
  BOSS_BONUS,
  FLY_WING_AUTO,
  FLY_WING_ITEM,
  RIFT,
  type RiftState,
  SERVER_TICK_HZ,
} from "../../shared/protocol.ts";
import { collides, isBlockedTile, PLAYER_SPEED, stepMovement, TICK_SECONDS } from "../../shared/simulation.ts";
import {
  addItems,
  addXp,
  addBonus,
  canHold,
  computeStats,
  raiseAttribute,
  unspent,
  consumeOne,
  createItem,
  depositItem,
  equip,
  switchBuild,
  resetAttributes,
  evolve,
  learnSkill,
  resetSkills,
  jobLevel,
  addJobXp,
  treeStates,
  skillLevel,
  passivesOf,
  inventorySlotsOf,
  cartSlotsOf,
  cartLoad,
  cartPutItem,
  cartTakeItem,
  withdrawItem,
  unequip,
  wornByInactive,
  countItem,
  removeItems,
  findOwnedItem,
  replaceOwnedItem,
  destroyOwnedItem,
  equipState,
  weaponRefineInfo,
  offhandWeapon,
  wornItems,
  normalizeBars,
  newItemUid,
  type CharacterData,
} from "./character.ts";
import {
  craftBaseChance,
  canForgeAffixes,
  forgeAffixes,
  rebuild,
  recipeAccepts,
  refineTable,
  rollCraftChance,
  rollRefine,
  salvageValue,
  soulFits,
  wornSoulEffects,
  type WornSoulEffects,
} from "./equipment.ts";
import { RECIPES, RECIPES_BY_ID, WEAPON_FORGE_MATERIALS, potionMaterials, type RecipeDef } from "./content/recipes.ts";
import {
  addHomunXp,
  canLearnHomunSkill,
  HOMUN_NUMBERS,
  HOMUN_SKILLS,
  homunName,
  homunSkillLevel,
  homunState,
  homunStats,
  newHomun,
  type HomunData,
  type HomunStats,
} from "./homunculus.ts";
import { craftPoints, ForgeRanking } from "./forge-ranking.ts";
import { config } from "./config.ts";
import { equipmentDef, ITEMS_BY_ID, POTION_COOLDOWN_MS, POTION_HEAL_MS, POTION_TOSS_FACTOR, slottedEquipmentOfZone, type ConsumableDef } from "./content/items.ts";
import { HUNTS, tierKills } from "./content/hunts.ts";
import { LOOT_TABLES, MVP_LOOT_TABLES } from "./content/loot.ts";
import { SHOP_BY_ITEM } from "./content/shop.ts";
import { MONSTER_TYPES_BY_ID, monsterStats, type MonsterSkill, type MonsterType } from "./content/monsters.ts";
import { elementModifier, PLAYER_DEF_ELEMENT } from "./combat/element.ts";
import {
  ailmentChancePct,
  ailmentDefElement,
  ailmentDurationMs,
  ailmentHpFloor,
  ailmentTickDamage,
  ailmentTickMs,
  BROKEN_BY_DAMAGE,
  INCAPACITATING,
  type AilmentTarget,
} from "./combat/ailments.ts";
import { jobXpGain, xpFactor, xpToNext } from "./content/progression.ts";
import {
  BOW_RANGE,
  MELEE_RANGE,
  SKILLS_BY_ID,
  type Ailment,
  type BuffEffect,
  type BuffFlag,
  type DamageEffect,
  type PassiveEffect,
  type SkillDef,
  type SkillEffect,
  type SkillLevelDef,
  jobTempo,
  JOB_ATTACK_TEMPO,
} from "./content/skills.ts";
import {
  fleeUnderPressure,
  healAmount,
  magicAttack,
  physicalAttack,
  regenAmount,
  roll,
  softDef,
  type Defender,
  type PhysicalAttacker,
} from "./combat/damage.ts";
import { weaponFits, type PlayerStats, type StatBonus, type StatModifier } from "./combat/stats.ts";
import type { WeaponType } from "../../shared/protocol.ts";
import { findPath } from "./pathfinding.ts";
import { advanceQuests, currentQuest, QUEST_GIVER_ZONE, ensureQuests, nextQuestReset, questReward, questTarget, toDailyQuest } from "./quests.ts";
import { distance, gateAt, gateToward, monsterZone, type Gate, type Zone } from "./zone.ts";
import { normalizeText } from "./validate.ts";
import { ensureDaily, nextDailyReset } from "./daily.ts";
import { applyReferenceBuild, REFERENCE_BUILDS_BY_ID, referenceBuildFits } from "./content/reference-builds.ts";

export type GameEvent = Extract<ServerMessage, { t: "event" }>;
export type PrivateMessage = Extract<
  ServerMessage,
  {
    t:
      | "loot"
      | "hunt_reward"
      | "quest_reward"
      | "rejected"
      | "craft_result"
      | "refine_result"
      | "affix_result"
      | "salvage_result"
      | "mvp_reward"
      | "boss_bonus"
      | "rift_reward"
      | "vend_shop"
      | "vend_sold"
      | "vend_closed";
  }
>;
/** Messages à toute la zone hors événements (contrat 2.13 : état des boss, victoire MVP). */
export type ZoneMessage = Extract<ServerMessage, { t: "boss_status" | "mvp" }>;
export type Announcement = Extract<ServerMessage, { t: "announce" | "rift" }>;

/** Un joueur vient d'entrer dans une porte : la passerelle le fait changer de zone. */
export interface ZoneTransfer {
  playerId: EntityId;
  gate: Gate;
}

/**
 * Soin sur la durée reçu ; temps de simulation (s). Vient d'une compétence (`skill`) ou d'une potion
 * (`item`) ; `carry` garde la fraction de PV pas encore rendue, pour ne rien perdre à l'arrondi.
 */
interface Hot {
  skill: SkillId | null;
  item?: ItemDefId;
  source: EntityId;
  perTick: number;
  carry?: number;
  ticksLeft: number;
  nextTickAt: number;
  until: number;
}

/** Dégâts sur la durée subis par un monstre ; `perTick` avant la défense (`type` dit laquelle, `fixed` : aucune). */
interface Dot {
  skill: SkillId;
  source: EntityId;
  type: "physical" | "magic" | "fixed";
  element: Element;
  perTick: number;
  ticksLeft: number;
  nextTickAt: number;
}

/** Affaiblissement d'un monstre ; `until` en temps de simulation (s). `pct` négatif = renforcement. */
interface Debuff {
  skill: SkillId;
  stat: "attack" | "defense" | "speed";
  pct: number;
  until: number;
}

/**
 * Renfort actif ; `until` en temps de simulation (s), converti en temps serveur dans `self`. `weapons` : ne compte
 * qu'avec ces armes. `flag` : effet sans stat. `source` et `song` : lanceur et chant (un seul chant par lanceur).
 */
interface Buff {
  /** Compétence d'origine ; `item:<id>` pour une potion de renfort ou une huile (2.19, voir `item`). */
  skill: SkillId;
  /** Potion de renfort ou huile d'origine (2.19). */
  item?: ItemDefId;
  stat?: StatKey;
  amount: number;
  until: number;
  weapons?: WeaponType[];
  flag?: BuffFlag;
  element?: Element;
  source?: EntityId;
  song?: boolean;
}

/** Compagnon invoqué (golem d'argile, plante carnivore) ; `until` en temps de simulation (s). */
/** Zone au sol (2.25) : Safety Wall, case de Fire Wall, Land Protector ; `until` en temps de simulation (s). */
interface GroundZone {
  id: EntityId;
  owner: EntityId;
  type: GroundType;
  skill: SkillDef;
  level: number;
  pos: Vec2;
  radius: number;
  until: number;
  /** Coups restants (Safety Wall, Fire Wall). */
  hitsLeft: number;
  /** Fire Wall : MATK en %, et dernier coup porté à chaque monstre (temps de simulation). */
  pct: number;
  lastHit: Map<EntityId, number>;
}

/** Piège au sol (2.22) ; `until` en temps de simulation (s). */
interface Trap {
  id: EntityId;
  owner: EntityId;
  skill: SkillDef;
  level: number;
  pos: Vec2;
  until: number;
}

export interface Companion {
  id: EntityId;
  kind: "companion";
  type: CompanionType;
  owner: EntityId;
  pos: Vec2;
  facing: number;
  until: number;
  nextAttackAt: number;
  /** Niveau de la compétence d'invocation. */
  level: number;
}

/** Homoncule présent dans le monde (2.21) ; ses données durables sont dans `CharacterData.homun`. */
interface HomunRuntime {
  id: EntityId;
  owner: EntityId;
  pos: Vec2;
  facing: number;
  nextAttackAt: number;
  /** Recharges de ses compétences, temps de simulation (s). */
  cooldowns: Map<string, number>;
  /** Ses propres renforts (Vol furtif, Vol accéléré, Soif de sang). */
  buffs: Array<{ key: "aspdPct" | "flee" | "atkPct" | "steal"; amount: number; until: number }>;
  /** Prochaine minute de faim. */
  nextHungerAt: number;
}

/** Effets passifs de la classe active, regroupés (recalculés par `refreshStats`). */
interface PassiveSet {
  all: PassiveEffect[];
  procs: Array<Extract<PassiveEffect, { kind: "proc" }>>;
  raceAtk: Partial<Record<string, number>>;
  raceReduce: Partial<Record<string, number>>;
  raceDamage: Partial<Record<string, number>>;
  elementResist: Partial<Record<string, number>>;
  regenFlat: number;
  regenPermil: number;
  rangeBonus: Array<{ tiles: number; weapons: WeaponType[] }>;
  shopPct: number;
  currencyPct: number;
  potionPct: number;
  /** Second tirage des composants de forge d'arme / de potion, en %. */
  loot: { weapon: number; potion: number };
  ravenAtk: number;
  companionPct: number;
  raven: boolean;
  mimic: boolean;
  craftPct: { weapon: number; armor: number; potion: number };
  skillBoost: Map<SkillId, { pct: number; hitPct: number }>;
  lowHp: Array<Extract<PassiveEffect, { kind: "lowHp" }>>;
  /** Deux armes (2.23) : dégâts de chaque main à l'attaque normale, en %. */
  hand: { right: number; left: number };
}

/** État actif (contrat 2.12) : fin et prochaine perte de PV (temps de simulation, s), responsable. */
interface AilmentState {
  until: number;
  source: EntityId | null;
  nextTickAt: number;
}

/** Confusion : prochain tirage (chaque seconde) et direction imposée jusque-là (`null` = déplacement normal). */
interface ConfusionState {
  nextRollAt: number;
  dir: Vec2 | null;
}

export interface Player {
  id: EntityId;
  kind: "player";
  /** Équipement en panne (contrat 2.13) : emplacement → fin de la panne (temps de simulation, s). */
  broken: Map<EquipSlot, number>;
  characterId: number;
  name: string;
  /** Données persistantes (niveau, XP, inventaire...). `pos` et `hp` y sont recopiés à la sauvegarde. */
  data: CharacterData;
  pos: Vec2;
  facing: number;
  /** PV, éventuellement fractionnaires (régénération) ; arrondis à l'envoi. */
  hp: number;
  /** Stats de la classe active, équipement, passifs et renforts compris (recalculées par `refreshStats`). */
  stats: PlayerStats;
  /** Passifs de la classe active (recalculés par `refreshStats`). */
  passives: PassiveSet;
  /** Sous le seuil d'une passive « PV bas » lors du dernier calcul des stats. */
  lowHpActive: boolean;
  /** Plumes de cygne (Valkyrie) et leur fin (temps de simulation). */
  spheres: number;
  spheresUntil: number;
  /** Caché jusqu'à ce temps de simulation ; `hiddenMove` : on peut bouger (Pas d'ombre). */
  hiddenUntil: number;
  hiddenMove: boolean;
  /** Barrière (Voile des dísir) : dégâts encore absorbables, coups restants. */
  barrier: { hp: number; hits: number; until: number } | null;
  /** Protégé par un autre joueur (Serment du gardien). */
  devotion: { by: EntityId; until: number; range: number } | null;
  /** Compétence de monstre copiée (Mimétisme de Loki), pour la prochaine attaque normale. */
  mimic: { ratioPct: number; hits: number; element?: Element } | null;
  /** Ripostes restantes de la Riposte venimeuse. */
  poisonReactLeft: number;
  /** Centre de la zone de chasse en rayon (pris à l'allumage de l'auto-combat) ; point d'ancrage du mode sur place. */
  huntCenter: Vec2;
  /** Dernier tick d'une compétence lancée à la main (la riposte attend ensuite comme après un déplacement). */
  manualSkillTick: number;
  /** Auto-combat sans cible proche depuis ce temps de simulation (Plume de Huginn automatique, 2.24), null = cible. */
  idleSince: number | null;
  /** Effets des âmes portées (recalculés par `refreshStats`). */
  souls: WornSoulEffects;
  /** Incantation en cours ; `until` en temps de simulation (s). */
  casting: { skill: SkillDef; level: number; target: Player | Monster; until: number } | null;
  /** Assis : régénération doublée. */
  sitting: boolean;
  /** Prochaine régénération naturelle (temps de simulation, s). */
  nextRegenAt: number;
  buffs: Buff[];
  hots: Hot[];
  respawnAt: number | null;
  lastDamagedAt: number;
  /** Dernière frappe donnée à un monstre (temps de simulation). */
  lastAttackAt: number;
  /** Porte sur laquelle se trouve le joueur : on ne passe une porte qu'en y entrant. */
  onGate: string | null;
  /** Dernières valeurs envoyées dans `self`, pour renvoyer `self` quand elles changent. */
  sentInCombat: boolean;
  sentAutoTarget: EntityId | null;

  /** File des `move` en attente (au plus `LIMITS.moveQueueMax`). */
  moveQueue: Array<{ seq: number; dir: Vec2 }>;
  /** Dernier `seq` reçu (les `seq` inférieurs ou égaux sont ignorés). */
  receivedSeq: number;
  /** `seq` du dernier `move` appliqué par un tick (renvoyé dans `snapshot.ackSeq`). */
  ackSeq: number;
  /** L'auto-combat est suspendu jusqu'à ce tick (déplacement manuel). */
  manualUntilTick: number;
  /** Chemin de `move_to` en cours, ou null. */
  moveToPath: Vec2[] | null;

  focus: EntityId | null;
  autoTarget: EntityId | null;
  autoPath: Vec2[] | null;
  nextRepathAt: number;
  /** L'auto-combat se repose (PV sous `restBelowPct`) : assis, pas de nouvelle cible avant tous les PV. */
  resting: boolean;
  /** Monstres jugés inaccessibles (ou combat vain, voir `config.auto.futileWindow`), ignorés jusqu'à l'instant donné. */
  unreachable: Map<EntityId, number>;
  /** Cible de l'auto-combat qui attaque le joueur : depuis quand, et ses PV à ce moment (mesure du combat vain). */
  autoEngage: { target: EntityId; since: number; hp: number } | null;

  /** Fin de recharge par compétence (temps de simulation, s). */
  cooldowns: Map<SkillId, number>;
  globalCooldownUntil: number;
  /** Renforts encore à lancer après `use_support`, dans l'ordre. */
  supportQueue: SkillId[];
  /** Fin de la recharge commune des potions (temps de simulation, s). */
  itemCooldownUntil: number;

  /** À renvoyer au joueur : `self`, `inventory`, `storage` et `cart`. */
  selfDirty: boolean;
  inventoryDirty: boolean;
  storageDirty: boolean;
  cartDirty: boolean;
  /** Quêtes automatisées : type de monstre chassé en ce moment (remplace le filtre de l'auto-combat). */
  questHunt: MonsterTypeId | null;
  /** Surveillance de l'automatisation des quêtes : dernier progrès vu (diagnostic des blocages). */
  questWatch: QuestWatch | null;
  /** Vendeur hors ligne (2.17) : reste dans le monde sans connexion, tant que son échoppe est ouverte. */
  offline: boolean;
  /** Effets d'état en cours (contrat 2.12). */
  ailments: Map<StatusAilment, AilmentState>;
  confusion: ConfusionState;
}

export interface Monster {
  id: EntityId;
  kind: "monster";
  type: MonsterType;
  pos: Vec2;
  facing: number;
  hp: number;
  maxHp: number;
  spawn: Vec2;
  respawnAt: number | null;
  nextAttackAt: number;
  /** Cible de riposte : le dernier joueur qui l'a frappé. */
  aggroTarget: EntityId | null;
  /** Premier joueur qui l'a frappé : lui seul gagne XP et butin. */
  taggedBy: EntityId | null;
  path: Vec2[] | null;
  nextRepathAt: number;
  wanderDir: Vec2;
  wanderUntil: number;
  debuffs: Debuff[];
  dots: Dot[];
  /** Camouflé (compétence de monstre) jusqu'à sa prochaine attaque. */
  hidden: boolean;
  /** Garde active : une part des frappes reçues est bloquée jusqu'à ce temps de simulation (s). */
  guardUntil: number;
  guardBlockPct: number;
  /** Accélération active jusqu'à ce temps de simulation (s) : AGI et vitesse en plus. */
  hasteUntil: number;
  hasteAgi: number;
  hasteSpeedPct: number;
  /** Prochaine tentative possible de chaque compétence de monstre (temps de simulation, s). */
  skillReadyAt: Map<string, number>;
  /** Effets d'état en cours (contrat 2.12). */
  ailments: Map<StatusAilment, AilmentState>;
  confusion: ConfusionState;
  /** Marque des Nornes : le prochain coup fait double dégâts. */
  marked: boolean;
  /** Déjà volé (Larcin) ou détroussé (Bourse d'autrui). */
  stolen: boolean;
  mugged: boolean;
  /** Prochain jet des compétences hors combat (poursuite, repos), une fois par seconde. */
  nextSkillRollAt: number;
  /** Compétence de monstre en cours d'incantation. */
  casting: { skill: MonsterSkill; target: EntityId | null; until: number } | null;
  /** Serviteur : boss qu'il escorte (contrat 2.13). */
  escortOf: EntityId | null;
  /** Boss : dégâts reçus par joueur depuis son apparition (récompense MVP). */
  damageBy: Map<EntityId, number>;
  /** Puissance / Frénésie actives jusqu'à ce temps de simulation (s) : ATK et cadence en plus, en %. */
  powerUntil: number;
  powerAtkPct: number;
  powerAspdPct: number;
  /** Boss mort : sa tombe (contrat 2.13). */
  tomb: { pos: Vec2; diedAt: number; party: string[]; mvp: string } | null;
  /** Boss : premier joueur qui l'a touché depuis son apparition (récompense de premier coup, 2.24). */
  firstHitBy: EntityId | null;
  /** Sorti d'une faille (2.24) : ne réapparaît pas. */
  rift: boolean;
}

/** Faille ouverte dans la zone (2.24). `until` en ms (horloge `now`). */
interface Rift {
  pos: Vec2;
  wave: number;
  until: number;
  /** Monstres vivants de la vague en cours. */
  alive: Set<EntityId>;
  /** Joueurs qui ont porté au moins un coup à un monstre de la faille. */
  participants: Set<EntityId>;
}

export type SkillResult = "ok" | RejectReason;

/** Auto-combat (2.16) : une compétence payée en pièces n'est lancée que sur un monstre au-dessus de ce % de PV. */
const AUTO_PAID_SKILL_MIN_HP_PCT = 30;

/** Fire Wall (2.25) : une case frappe un même monstre au plus une fois par intervalle, en secondes. */
const FIRE_WALL_HIT_S = 0.3;

export interface PlayerSpawnInput {
  characterId: number;
  name: string;
  data: CharacterData;
}

export interface WorldOptions {
  /** Générateur aléatoire dans [0, 1[ (injectable pour des tests déterministes). */
  rng?: () => number;
  /** Faire apparaître les monstres de la zone (désactivable dans les tests). */
  spawnMonsters?: boolean;
  /** Membres du groupe d'un joueur, lui compris (toutes zones) ; absent = jamais de groupe. */
  partyOf?: PartyResolver;
  /** Horloge murale en ms Unix (jour des quêtes journalières) ; `Date.now` par défaut. */
  now?: () => number;
  /** Journal de diagnostic (automatisation des quêtes) ; muet par défaut. */
  log?: (msg: string) => void;
  /** Classement des forgerons, commun à toutes les zones (2.16) ; un classement propre à la zone par défaut. */
  forgeRanking?: ForgeRanking;
}

/** Dernier progrès de l'automatisation des quêtes : position, victoires et temps de simulation. */
export interface QuestWatch {
  at: number;
  pos: Vec2;
  kills: number;
  zone: string;
  reported: boolean;
}

/** Délai sans progrès (s) avant de journaliser un blocage de l'automatisation des quêtes. */
const QUEST_STALL_SECONDS = 30;

/** Membres du groupe d'un joueur, lui compris ; `null` s'il n'a pas de groupe. */
export type PartyResolver = (id: EntityId) => readonly EntityId[] | null;

export class World {
  readonly zone: Zone;
  /** Classement des forgerons (2.16). */
  readonly forgeRanking: ForgeRanking;
  /** Temps de simulation écoulé, en secondes. */
  time = 0;
  tick = 0;

  private readonly players = new Map<EntityId, Player>();
  private readonly monsters = new Map<EntityId, Monster>();
  private readonly companions = new Map<EntityId, Companion>();
  /** Homoncules présents (2.21), par maître. */
  private readonly homuns = new Map<EntityId, HomunRuntime>();
  private nextCompanionId = 1;
  private readonly traps = new Map<EntityId, Trap>();
  private nextTrapId = 1;
  private readonly grounds = new Map<EntityId, GroundZone>();
  private nextGroundId = 1;
  private events: GameEvent[] = [];
  private outbox: Array<{ to: EntityId; msg: PrivateMessage }> = [];
  private announcements: Announcement[] = [];
  private zoneMessages: ZoneMessage[] = [];
  private transfers: ZoneTransfer[] = [];
  /** Vendeurs hors ligne à retirer (2.17). */
  private departures: EntityId[] = [];
  /** Acheteurs qui ont ouvert chaque échoppe, par vendeur (prévenus à sa fermeture). */
  private readonly browsers = new Map<EntityId, Set<EntityId>>();
  private readonly rng: () => number;
  /**
   * Tirages des armes sans emplacement en butin (19/12/2026) : flux à part, pour que leur ajout ne décale pas les
   * tirages du combat (les simulations d'équilibrage à graine fixe restent identiques). Graine fixe si `rng` l'est.
   */
  private readonly weaponDropRng: () => number;
  /** Écart entre les taux de butin réglés et ceux de Ragnarok (19/12/2026), sur un flux à part : voir `rollLoot`. */
  private readonly lootRng: () => number;
  private readonly now: () => number;
  private nextMonsterId = 1;
  /** Groupes (fournis par la passerelle, communs à toutes les zones). */
  partyOf: PartyResolver;
  private readonly log: (msg: string) => void;
  /** Faille ouverte dans la zone (2.24), null = aucune. */
  private rift: Rift | null = null;

  constructor(zone: Zone, options: WorldOptions = {}) {
    this.zone = zone;
    this.rng = options.rng ?? Math.random;
    if (options.rng) {
      let seed = 0x9e3779b9;
      this.weaponDropRng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0), seed / 4294967296);
      let lootSeed = 0x85ebca6b;
      this.lootRng = () => ((lootSeed = (Math.imul(lootSeed, 1664525) + 1013904223) >>> 0), lootSeed / 4294967296);
    } else {
      this.weaponDropRng = Math.random;
      this.lootRng = Math.random;
    }
    this.now = options.now ?? Date.now;
    this.partyOf = options.partyOf ?? (() => null);
    this.log = options.log ?? (() => {});
    this.forgeRanking = options.forgeRanking ?? new ForgeRanking();
    // Forgerons classés changés : l'ATK des armes à leur nom change pour ceux qui les portent.
    this.forgeRanking.onChange(() => {
      for (const p of this.players.values()) this.refreshStats(p);
    });
    if (options.spawnMonsters ?? true) {
      for (const spawn of zone.monsterSpawns) this.addMonster(spawn.type, spawn.pos);
      if (zone.boss) this.spawnBoss(zone.boss);
    }
  }

  // -------------------------------------------------------------------------
  // Entités
  // -------------------------------------------------------------------------

  static playerEntityId(characterId: number): EntityId {
    return `p${characterId}`;
  }

  addPlayer(input: PlayerSpawnInput): Player {
    const data = input.data;
    this.forgeRanking.ensure(input.name, data.forgePoints);
    const stats = computeStats(data, {}, [], this.forgeRanking.rankedNames());
    let pos = data.zone === this.zone.info.id ? { ...data.pos } : { ...this.zone.playerSpawn };
    // Position enregistrée devenue invalide (zone modifiée depuis) : retour au point d'apparition.
    if (!this.isValidPosition(pos)) pos = { ...this.zone.playerSpawn };
    let hp = data.hp;
    if (!(hp > 0)) {
      // Personnage sauvegardé mort : il réapparaît directement.
      hp = stats.derived.maxHp;
      pos = { ...this.zone.playerSpawn };
    }
    const player: Player = {
      id: World.playerEntityId(input.characterId),
      kind: "player",
      characterId: input.characterId,
      name: input.name,
      data,
      pos,
      facing: 0,
      hp: Math.min(hp, stats.derived.maxHp),
      stats,
      passives: passiveSet(passivesOf(data)),
      lowHpActive: false,
      spheres: 0,
      spheresUntil: 0,
      hiddenUntil: 0,
      hiddenMove: false,
      barrier: null,
      devotion: null,
      mimic: null,
      poisonReactLeft: 0,
      ailments: new Map(),
      confusion: { nextRollAt: 0, dir: null },
      huntCenter: { ...pos },
      manualSkillTick: -Infinity,
      idleSince: null,
      souls: wornSoulEffects(wornItems(data)),
      casting: null,
      sitting: false,
      nextRegenAt: REGEN.intervalMs / 1000,
      buffs: [],
      hots: [],
      respawnAt: null,
      lastDamagedAt: -Infinity,
      lastAttackAt: -Infinity,
      onGate: gateAt(this.zone, pos)?.id ?? null,
      sentInCombat: false,
      sentAutoTarget: null,
      moveQueue: [],
      receivedSeq: -1,
      ackSeq: 0,
      manualUntilTick: 0,
      moveToPath: null,
      focus: null,
      autoTarget: null,
      autoPath: null,
      nextRepathAt: 0,
      resting: false,
      unreachable: new Map(),
      autoEngage: null,
      broken: new Map(),
      cooldowns: new Map(),
      globalCooldownUntil: 0,
      supportQueue: [],
      itemCooldownUntil: 0,
      selfDirty: false,
      inventoryDirty: false,
      storageDirty: false,
      cartDirty: false,
      questHunt: null,
      questWatch: null,
      offline: false,
    };
    // Échoppe ouverte (reconnexion, redémarrage) : le vendeur est toujours assis.
    if (data.vending) player.sitting = true;
    ensureQuests(data, this.now());
    ensureDaily(data, this.now());
    this.players.set(player.id, player);
    return player;
  }

  /** Retire un joueur ; les monstres qu'il avait attribués ou provoqués sont libérés. */
  removePlayer(id: EntityId): Player | undefined {
    const p = this.players.get(id);
    if (!p) return undefined;
    this.syncData(p);
    this.players.delete(id);
    this.browsers.delete(id);
    for (const set of this.browsers.values()) set.delete(id);
    this.dismissCompanions(id);
    for (const t of [...this.traps.values()]) if (t.owner === id) this.traps.delete(t.id);
    for (const g of [...this.grounds.values()]) if (g.owner === id) this.grounds.delete(g.id);
    for (const m of this.monsters.values()) {
      if (m.taggedBy === id) m.taggedBy = null;
      if (m.aggroTarget === id) this.loseTarget(m);
    }
    return p;
  }

  addMonster(typeId: MonsterTypeId, spawn: Vec2): Monster {
    const type = MONSTER_TYPES_BY_ID.get(typeId);
    if (!type) throw new Error(`type de monstre inconnu : ${typeId}`);
    const monster: Monster = {
      id: `m${this.nextMonsterId++}`,
      kind: "monster",
      type,
      pos: { ...spawn },
      facing: 0,
      hp: type.maxHp,
      maxHp: type.maxHp,
      spawn: { ...spawn },
      respawnAt: null,
      nextAttackAt: 0,
      aggroTarget: null,
      taggedBy: null,
      path: null,
      nextRepathAt: 0,
      wanderDir: { x: 0, y: 0 },
      wanderUntil: 0,
      debuffs: [],
      dots: [],
      hidden: false,
      guardUntil: 0,
      guardBlockPct: 0,
      hasteUntil: 0,
      hasteAgi: 0,
      hasteSpeedPct: 0,
      skillReadyAt: new Map(),
      nextSkillRollAt: 0,
      casting: null,
      ailments: new Map(),
      confusion: { nextRollAt: 0, dir: null },
      marked: false,
      stolen: false,
      mugged: false,
      escortOf: null,
      damageBy: new Map(),
      powerUntil: 0,
      powerAtkPct: 0,
      powerAspdPct: 0,
      tomb: null,
      firstHitBy: null,
      rift: false,
    };
    this.monsters.set(monster.id, monster);
    return monster;
  }

  // -------------------------------------------------------------------------
  // Boss de zone façon MVP (contrat 2.13)
  // -------------------------------------------------------------------------

  /** Fait apparaître le boss de la zone en un point au hasard, avec son escorte d'apparition. */
  private spawnBoss(typeId: MonsterTypeId): Monster {
    const m = this.addMonster(typeId, this.randomBossSpot());
    this.onBossSpawn(m);
    return m;
  }

  /** Tuile de sol au hasard, loin de l'arrivée des joueurs et des portes. */
  private randomBossSpot(): Vec2 {
    const { width, height, tiles } = this.zone.info;
    const far = (pos: Vec2) =>
      distance(pos, this.zone.playerSpawn) > config.boss.spawnClearance &&
      this.zone.gates.every((g) => distance(pos, g.center) > config.boss.spawnClearance);
    for (let i = 0; i < 500; i++) {
      const x = Math.floor(this.rng() * width);
      const y = Math.floor(this.rng() * height);
      const pos = { x: x + 0.5, y: y + 0.5 };
      if (tiles[y]?.[x] === 0 && far(pos) && this.isValidPosition(pos)) return pos;
    }
    return { ...this.zone.playerSpawn };
  }

  /** Apparition d'un boss : annonce de son état et compétences d'apparition (escorte). */
  private onBossSpawn(m: Monster): void {
    m.damageBy.clear();
    m.firstHitBy = null;
    m.tomb = null;
    for (const skill of m.type.skills) {
      if (skill.states.includes("spawn")) this.applyMonsterSkill(m, skill, null);
    }
    this.zoneMessages.push({ t: "boss_status", status: this.bossStatus(m) });
  }

  private bossStatus(m: Monster): BossStatus {
    return {
      monsterType: m.type.id,
      alive: m.respawnAt === null,
      respawnMinMs: m.type.respawnDelay * 1000,
      respawnMaxMs: (m.type.respawnDelay + m.type.respawnSpread) * 1000,
      ...(m.tomb ? { tomb: structuredClone(m.tomb) } : {}),
    };
  }

  /** État des boss de la zone. */
  bossStatuses(): BossStatus[] {
    return [...this.monsters.values()].filter((m) => m.type.mvp).map((m) => this.bossStatus(m));
  }

  /** Informations de zone à envoyer (`welcome`, `zone_change`), état des boss compris. */
  zoneInfo(): ZoneInfo {
    return { ...this.zone.info, bosses: this.bossStatuses() };
  }

  /** Serviteurs vivants d'un boss. */
  private escortsOf(m: Monster): Monster[] {
    return [...this.monsters.values()].filter((o) => o.escortOf === m.id && o.respawnAt === null);
  }

  /** Boss ou serviteur : l'auto-combat les évite ou ne vise que le boss (réglage `bosses`). */
  private isBossKind(m: Monster): boolean {
    return m.type.mvp || m.type.escort;
  }

  getPlayer(id: EntityId): Player | undefined {
    return this.players.get(id);
  }

  getMonster(id: EntityId): Monster | undefined {
    return this.monsters.get(id);
  }

  allPlayers(): Player[] {
    return [...this.players.values()];
  }

  allMonsters(): Monster[] {
    return [...this.monsters.values()];
  }

  isValidPosition(pos: Vec2): boolean {
    return Number.isFinite(pos.x) && Number.isFinite(pos.y) && !collides(this.zone.info, pos);
  }

  /** Recopie position et PV dans les données persistantes (avant sauvegarde). */
  syncData(p: Player): CharacterData {
    p.data.zone = this.zone.info.id;
    p.data.pos = { x: p.pos.x, y: p.pos.y };
    p.data.hp = p.respawnAt !== null ? 0 : Math.ceil(p.hp);
    return p.data;
  }

  /** PV max effectifs (équipement et renforts compris). */
  maxHpOf(p: Player): number {
    return p.stats.derived.maxHp;
  }

  /** Vrai si le joueur a frappé ou été frappé il y a moins de `combatWindow` secondes. */
  isInCombat(p: Player): boolean {
    const last = Math.max(p.lastDamagedAt, p.lastAttackAt);
    return this.time - last < config.player.combatWindow;
  }

  /** État propre du joueur. `nowMs` = horloge serveur (`Date.now()`) pour les fins de recharge. */
  selfState(p: Player, nowMs: number): SelfState {
    const d = p.data;
    // Temps de simulation (s) → temps serveur (ms).
    const toServerTime = (t: number) => Math.round(nowMs + (t - this.time) * 1000);
    const cooldownsUntil: Record<SkillId, number> = {};
    for (const [skill, until] of p.cooldowns) {
      if (until > this.time) cooldownsUntil[skill] = toServerTime(until);
    }
    const inCombat = this.isInCombat(p);
    p.sentInCombat = inCombat;
    p.sentAutoTarget = p.autoTarget;
    return {
      level: d.level,
      xp: d.xp,
      xpToNext: xpToNext(d.level),
      currency: d.currency,
      huntCurrency: d.huntCurrency,
      inventorySize: inventorySlotsOf(d),
      cartSize: cartSlotsOf(d),
      job: d.job,
      jobLevel: jobLevel(d, d.job),
      jobXp: d.jobs[d.job]?.xp ?? 0,
      jobXpToNext: jobXpToNext(d.job, jobLevel(d, d.job)),
      build: d.build,
      jobs: Object.fromEntries(JOBS.filter((j) => jobLevel(d, j) > 0).map((j) => [j, jobLevel(d, j)])),
      skills: treeStates(d),
      attributes: { ...d.attributes },
      attributeBonus: { ...p.stats.attributeBonus },
      derived: { ...p.stats.derived },
      unspentPoints: unspent(d),
      casting: p.casting
        ? { skill: p.casting.skill.id, target: p.casting.target.id, until: toServerTime(p.casting.until) }
        : null,
      sitting: p.sitting,
      autoCombat: { ...structuredClone(d.autoCombat), target: p.autoTarget },
      equipment: structuredClone(d.equipment),
      ...(p.broken.size > 0 ? { broken: [...p.broken].map(([slot, until]) => ({ slot, until: toServerTime(until) })) } : {}),
      wornElsewhere: d.wardrobe.map((item) => ({ item: structuredClone(item), builds: wornByInactive(d, item.uid) })),
      cooldownsUntil,
      globalCooldownUntil: p.globalCooldownUntil > this.time ? toServerTime(p.globalCooldownUntil) : 0,
      itemCooldownUntil: p.itemCooldownUntil > this.time ? toServerTime(p.itemCooldownUntil) : 0,
      buffs: p.buffs.map((b) => ({
        ...(b.item ? { item: b.item } : { skill: b.skill }),
        ...(b.stat ? { stat: b.stat } : {}),
        amount: b.amount,
        ...(b.element ? { element: b.element } : {}),
        until: toServerTime(b.until),
      })),
      hots: p.hots.map((h) => ({ ...(h.skill ? { skill: h.skill } : {}), ...(h.item ? { item: h.item } : {}), source: h.source, until: toServerTime(h.until) })),
      inCombat,
      hunts: structuredClone(d.hunts),
      quests: d.quests.list.map(toDailyQuest),
      questsResetAt: nextQuestReset(nowMs),
      questsTaken: d.quests.taken,
      questAuto: d.quests.auto,
      ...(d.vending ? { vending: this.vendingState(p) } : {}),
      ...(d.homun ? { homun: this.homunSelfState(p)! } : {}),
      bonus: { remainingMs: Math.max(0, Math.round(d.daily.bonusMs)), active: d.daily.bonusActive, resetAt: nextDailyReset(nowMs) },
    };
  }

  // -------------------------------------------------------------------------
  // Intentions des joueurs
  // -------------------------------------------------------------------------

  /**
   * Met un `move` en file. Un `seq` inférieur ou égal au dernier reçu est ignoré ;
   * au-delà de `LIMITS.moveQueueMax` en attente, les plus anciens sont jetés.
   */
  queueMove(playerId: EntityId, seq: number, dir: Vec2): void {
    const p = this.players.get(playerId);
    if (!p || seq <= p.receivedSeq) return;
    p.receivedSeq = seq;
    p.moveQueue.push({ seq, dir: { x: dir.x, y: dir.y } });
    while (p.moveQueue.length > LIMITS.moveQueueMax) p.moveQueue.shift();
  }

  /** Aller jusqu'à un point par le chemin le plus court. Annulé par un `move` non nul. */
  moveTo(playerId: EntityId, pos: Vec2): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (p.respawnAt !== null) return "dead";
    if (isBlockedTile(this.zone.info, Math.floor(pos.x), Math.floor(pos.y))) return "unreachable";
    const path = findPath(this.zone.info, p.pos, pos);
    if (!path) return "unreachable";
    this.stopQuestAuto(p, "move_to");
    p.moveToPath = path;
    p.autoTarget = null;
    p.autoPath = null;
    return "ok";
  }

  /** Cible prioritaire de l'auto-combat (`null` pour l'effacer). */
  setFocus(playerId: EntityId, target: EntityId | null): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (target === null) {
      p.focus = null;
      return "ok";
    }
    const m = this.monsters.get(target);
    if (!m || m.respawnAt !== null) return "invalid_target";
    p.focus = target;
    if (p.autoTarget !== target) {
      p.autoTarget = null;
      p.autoPath = null;
    }
    return "ok";
  }

  setAutoEnabled(playerId: EntityId, enabled: boolean): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.data.autoCombat.enabled = enabled;
    this.stopQuestAuto(p, `auto_toggle ${enabled ? "on" : "off"}`);
    // Zone de chasse en rayon : autour du point où l'auto-combat est allumé.
    if (enabled) p.huntCenter = { ...p.pos };
    if (!enabled) {
      p.autoTarget = null;
      p.autoPath = null;
    }
    p.selfDirty = true;
  }

  setAutoConfig(playerId: EntityId, cfg: AutoCombatConfig): void {
    const p = this.players.get(playerId);
    if (!p) return;
    const config = structuredClone(cfg);
    Object.assign(config, normalizeBars(config.skillOrder, config.supportOrder, (id) => this.levelOf(p, SKILLS_BY_ID.get(id)!) > 0));
    p.data.autoCombat.config = config;
    p.huntCenter = { ...p.pos };
    this.stopQuestAuto(p, "auto_config");
    // Les cibles autorisées ont pu changer : on rechoisit.
    p.autoTarget = null;
    p.autoPath = null;
    p.selfDirty = true;
  }

  /** Compétence lancée à la main : passe avant l'auto-combat pour cette action. */
  useSkill(playerId: EntityId, skillId: SkillId, targetId: EntityId | null): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    const skill = SKILLS_BY_ID.get(skillId);
    if (!skill) return "not_unlocked";
    // Apprise d'abord, pour que le refus reste `not_unlocked` quelle que soit la cible.
    if (this.levelOf(p, skill) === 0) return "not_unlocked";
    if (skill.target === "passive" || skill.chained) return "invalid_skill";
    // Barre unique (Ragnarok 3) : seulement ce qui est sur la barre ou dans la liste de soutien.
    const { skillOrder, supportOrder } = p.data.autoCombat.config;
    if (!skill.basic && !skillOrder.includes(skill.id) && !supportOrder.includes(skill.id)) return "not_on_bar";
    // Lancer une compétence soi-même, c'est reprendre la main.
    this.stopQuestAuto(p, `compétence ${skill.id}`);
    p.manualSkillTick = this.tick;
    let target: Player | Monster | null;
    if (targetId === null) {
      // `enemy` sans cible : la cible de l'auto-combat, à défaut le monstre autorisé le plus proche à portée.
      target = skill.target === "enemy" ? this.defaultEnemyTarget(p, skill) : null;
      if (skill.target === "enemy" && !target) return "invalid_target";
    } else {
      target = this.monsters.get(targetId) ?? this.players.get(targetId) ?? null;
      if (!target) return "invalid_target";
    }
    return this.castSkill(p, skill, target);
  }

  /** Bouton de soutien : la liste de soutien sera lancée à la suite (`runSupportQueue`). */
  useSupport(playerId: EntityId): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (p.respawnAt !== null) return "dead";
    const list = p.data.autoCombat.config.supportOrder.filter((id) => this.levelOf(p, SKILLS_BY_ID.get(id)!) > 0);
    if (list.length === 0) return "invalid_skill";
    p.supportQueue = list;
    return "ok";
  }

  /**
   * Lance le prochain renfort de la file du bouton de soutien : attend le délai après lancer, saute ce qui ne
   * peut pas partir (recharge propre, condition, aucune cible).
   */
  private runSupportQueue(p: Player): void {
    while (p.supportQueue.length > 0) {
      if (p.casting || this.time < p.globalCooldownUntil) return;
      const skill = SKILLS_BY_ID.get(p.supportQueue[0]!)!;
      const level = this.levelOf(p, skill);
      const def = level > 0 ? skill.levels[level - 1]! : null;
      if (!def || !this.skillReady(p, skill) || this.needsMet(p, skill, def) !== "ok") {
        p.supportQueue.shift();
        continue;
      }
      const target = this.supportBuffTarget(p, skill, def) ?? p;
      const result = this.castSkill(p, skill, target);
      if (result === "cooldown") return;
      p.supportQueue.shift();
      if (result === "ok") return;
    }
  }

  /** Cible d'un renfort : soi s'il le faut, sinon un membre du groupe à portée qui ne l'a pas ; `null` sinon. */
  private supportBuffTarget(p: Player, skill: SkillDef, def: SkillLevelDef): Player | null {
    const range = this.rangeOf(p, skill, this.levelOf(p, skill));
    const party = (this.partyOf(p.id) ?? [p.id]).map((id) => this.players.get(id)).filter((a): a is Player => !!a);
    const near = (a: Player) => a === p || distance(p.pos, a.pos) <= range;
    if (def.effects.some((e) => e.kind === "devotion")) {
      return party.find((a) => a !== p && a.respawnAt === null && near(a) && !a.devotion) ?? null;
    }
    const lacks = (a: Player) => {
      if (a.respawnAt !== null) return false;
      if (def.effects.some((e) => e.kind === "barrier")) return !a.barrier || a.barrier.until <= this.time;
      return !a.buffs.some((b) => b.skill === skill.id && b.until > this.time);
    };
    if (skill.target === "self" || def.area) return lacks(p) ? p : null;
    return party.find((a) => near(a) && lacks(a)) ?? null;
  }

  /** Cible par défaut d'une compétence `enemy` lancée avec `target: null`. */
  private defaultEnemyTarget(p: Player, skill: SkillDef): Monster | null {
    const auto = p.autoTarget ? this.monsters.get(p.autoTarget) : undefined;
    if (this.isAlive(auto)) return auto;
    const range = this.rangeOf(p, skill, Math.max(1, this.levelOf(p, skill)));
    let best: Monster | null = null;
    let bestDist = Infinity;
    for (const m of this.monsters.values()) {
      if (!this.isAlive(m) || !this.allowedByConfig(p, m) || this.isBossKind(m)) continue;
      if (!this.freeFor(m, p)) continue;
      const d = distance(p.pos, m.pos);
      if (d <= range && d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    return best;
  }

  /** Après un changement de classe : renforts, soins, compagnons, plumes et cible venaient de l'ancienne. */
  private jobChanged(p: Player): void {
    // Les potions de renfort et huiles (2.19) ne viennent pas de la classe : elles restent.
    p.buffs = p.buffs.filter((b) => b.item);
    p.hots = p.hots.filter((h) => h.item);
    p.spheres = 0;
    p.hiddenUntil = 0;
    p.mimic = null;
    p.autoTarget = null;
    p.autoPath = null;
    this.dismissCompanions(p.id);
    this.refreshStats(p);
    p.inventoryDirty = true;
  }

  /** Passe à un autre build enregistré (2.20) : préréglage complet. Refusé en combat. */
  setBuild(playerId: EntityId, build: number): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (this.isInCombat(p)) return "in_combat";
    if (p.data.build === build) return "ok";
    switchBuild(p.data, build);
    this.jobChanged(p);
    return "ok";
  }

  /** Remet à zéro les attributs du build actif (2.20), gratuit, hors combat. */
  resetAttributePoints(playerId: EntityId): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (this.isInCombat(p)) return "in_combat";
    resetAttributes(p.data);
    this.refreshStats(p);
    return "ok";
  }

  /** Allume ou met en pause l'heure de bonus (2.24). */
  setBonus(playerId: EntityId, enabled: boolean): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (p.respawnAt !== null) return "dead";
    ensureDaily(p.data, this.now());
    if (enabled && p.data.daily.bonusMs <= 0) return "conditions";
    p.data.daily.bonusActive = enabled;
    p.selfDirty = true;
    return "ok";
  }

  /** Multiplicateur de l'heure de bonus pour ce joueur (2.24) : 1 sans bonus allumé. */
  bonusMultiplier(p: Player): number {
    const d = p.data.daily;
    return d.bonusActive && d.bonusMs > 0 && !p.offline ? BONUS_HOUR.multiplier : 1;
  }

  /** Build conseillé (2.24) : points libres dépensés et barres remplies, sans rien remettre à zéro. */
  applyReferenceBuild(playerId: EntityId, id: string): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    const build = REFERENCE_BUILDS_BY_ID.get(id);
    if (!build || !referenceBuildFits(build, p.data.job)) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    if (this.isInCombat(p)) return "in_combat";
    applyReferenceBuild(p.data, build);
    this.refreshStats(p);
    p.selfDirty = true;
    return "ok";
  }

  /** Évolue, une fois pour toutes (classe de départ au métier maximal requis), puis comme `setBuild`. */
  evolveJob(playerId: EntityId, job: Evolution): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (this.isInCombat(p)) return "in_combat";
    if (p.data.job === job) return "ok";
    const result = evolve(p.data, job);
    if (result !== "ok") return result;
    this.jobChanged(p);
    return "ok";
  }

  /**
   * Apprend un niveau de compétence. Une compétence active apprise pour la première fois prend une place libre
   * de l'ordre d'auto-combat (le joueur la retire à son gré).
   */
  learn(playerId: EntityId, skillId: SkillId): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_skill";
    const before = skillLevel(p.data, skillId);
    const result = learnSkill(p.data, skillId);
    if (result !== "ok") return result;
    const skill = SKILLS_BY_ID.get(skillId)!;
    const cfg = p.data.autoCombat.config;
    if (before === 0 && skill.target !== "passive" && !skill.chained) {
      const order = skill.support ? cfg.supportOrder : cfg.skillOrder;
      const slots = skill.support ? SUPPORT_SKILL_SLOTS : AUTO_SKILL_SLOTS;
      if (order.length < slots && !order.includes(skillId)) order.push(skillId);
    }
    this.refreshStats(p);
    return "ok";
  }

  /** Remet un arbre à zéro : hors combat. */
  resetTree(playerId: EntityId, tree: SkillTree): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_skill";
    if (this.isInCombat(p)) return "in_combat";
    const result = resetSkills(p.data, tree);
    if (result !== "ok") return result;
    // Ce qui venait des compétences retirées s'arrête.
    p.buffs = p.buffs.filter((b) => b.source !== p.id || this.levelOf(p, SKILLS_BY_ID.get(b.skill)!) > 0);
    if (this.levelOf(p, SKILLS_BY_ID.get("swan_feathers")!) === 0) p.spheres = 0;
    this.dismissCompanions(p.id);
    this.refreshStats(p);
    return "ok";
  }

  equipItem(playerId: EntityId, uid: string, offhand = false): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    const result = equip(p.data, uid, offhand);
    if (result !== "ok") return result;
    this.refreshStats(p);
    p.inventoryDirty = true;
    return "ok";
  }

  unequipItem(playerId: EntityId, slot: EquipSlot): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    const result = unequip(p.data, slot);
    if (result !== "ok") return result;
    this.refreshStats(p);
    p.inventoryDirty = true;
    return "ok";
  }

  /** Boit un consommable de l'inventaire (une unité). */
  useItem(playerId: EntityId, uid: string, targetId?: EntityId): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    const item = p.data.inventory.find((i) => i.uid === uid);
    const def = item ? ITEMS_BY_ID.get(item.def) : undefined;
    if (!item || def?.kind !== "consumable") return "invalid_item";
    // Potion de renfort lancée sur un autre joueur (2.19, Lancer de potion) : niveau requis du receveur.
    if (targetId !== undefined && targetId !== p.id) return this.throwBuffPotion(p, uid, def, targetId);
    if (def.minLevel > p.data.level) return "not_unlocked";
    if (this.incapacitated(p)) return "incapacitated";
    // Aliment d'homoncule (2.21) : donné à la main.
    if (def.homunFood) return this.feedHomun(p, uid) ? "ok" : "invalid_item";
    // Plume de Huginn (2.24) : sans recharge de potion.
    if (def.teleport) return this.flyWing(p, uid);
    // Potions de renfort et huiles (2.19) : sans recharge de potion.
    if (def.buff || def.oil) {
      consumeOne(p.data, uid);
      p.inventoryDirty = true;
      this.applyBuffPotion(p, def);
      return "ok";
    }
    if (this.time < p.itemCooldownUntil) return "cooldown";
    // Une seule potion de PV à la fois : refusée tant que le soin de la précédente agit.
    if (def.heal > 0 && this.potionHealing(p)) return "cooldown";
    this.drinkPotion(p, uid, def);
    return "ok";
  }

  /** Achat à la boutique : tout ou rien (monnaie et place vérifiées avant). */
  buy(playerId: EntityId, defId: string, quantity: number): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    const offer = SHOP_BY_ITEM.get(defId);
    if (!offer || !Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.buyMax) return "invalid_item";
    // Bon marché, Marchandage forcé : boutique moins chère (Ragnarok : au moins 1 par article).
    const cost = Math.max(1, Math.floor((offer.price * (100 - p.passives.shopPct)) / 100)) * quantity;
    if (cost > p.data.currency) return "not_enough_currency";
    const items = [createItem(offer.item, { quantity })];
    if (!canHold(p.data, items)) return "inventory_full";
    p.data.currency -= cost;
    addItems(p.data, items);
    p.selfDirty = true;
    p.inventoryDirty = true;
    return "ok";
  }

  // -------------------------------------------------------------------------
  // Forge : fabrication, raffinage, affixes, âmes, recyclage (contrat 2.9)
  // -------------------------------------------------------------------------

  /** Recettes telles qu'envoyées à ce joueur (chance de base selon ses stats). */
  recipesFor(playerId: EntityId): Recipe[] {
    const p = this.players.get(playerId);
    return RECIPES.map((r) => {
      const a = p?.stats.attributes;
      const def = equipmentDef(r.item);
      const chance = def
        ? craftBaseChance(def, p?.data.level ?? 1, a?.dex ?? 1, a?.luk ?? 1, 0, false, p ? this.craftBonus(p, def) : 0)
        : this.potionBaseChance(p, r);
      return {
        id: r.id,
        item: createItem(r.item, { slotted: r.slotted, uid: `recipe:${r.id}` }),
        materials: r.materials.map((m) => ({ item: m.item, name: ITEMS_BY_ID.get(m.item)?.name ?? m.item, quantity: m.quantity })),
        currency: r.currency,
        minLevel: r.minLevel,
        slotted: r.slotted,
        baseChance: Math.round(chance),
        ...(r.potion ? { requires: { skill: r.potion.skill, level: r.potion.level } } : {}),
      };
    });
  }

  /**
   * Chance de base d'une potion (2.19), sans le dé : `20 + Préparation (3 par niveau) + Science des potions
   * + 0,1 × (DEX + CHA) + 0,2 × niveau − difficulté`.
   */
  private potionBaseChance(p: Player | undefined, r: RecipeDef): number {
    if (!p) return 0;
    const a = p.stats.attributes;
    if (r.potion?.fixedChance !== undefined) return r.potion.fixedChance;
    return 20 + p.passives.craftPct.potion + 0.1 * (a.dex + a.luk) + 0.2 * p.data.level - (r.potion?.difficulty ?? 0);
  }

  /** Fabrication d'une potion de l'Alchimiste (2.19) : compétence exigée, ni éclats ni élément. */
  private craftPotion(p: Player, recipe: RecipeDef, stars: number, element?: Element): SkillResult {
    const need = recipe.potion!;
    if (stars !== 0 || element !== undefined) return "invalid_item";
    if (skillLevel(p.data, need.skill) < need.level) return "not_unlocked";
    const cost = this.hasCost(p, recipe.materials, recipe.currency);
    if (cost !== "ok") return cost;
    if (!canHold(p.data, [createItem(recipe.item)])) return "inventory_full";
    this.payCost(p, recipe.materials, recipe.currency);
    const die = 1 + Math.floor(this.rng() * 10);
    const chance = recipe.potion?.fixedChance ?? Math.min(100, Math.max(1, Math.round(this.potionBaseChance(p, recipe) + die)));
    if (this.rng() * 100 >= chance) {
      this.outbox.push({ to: p.id, msg: { t: "craft_result", recipe: recipe.id, success: false, chance } });
      return "ok";
    }
    const item = createItem(recipe.item);
    addItems(p.data, [item]);
    this.outbox.push({ to: p.id, msg: { t: "craft_result", recipe: recipe.id, success: true, chance, item } });
    return "ok";
  }

  /** Compétences de fabrication (Science des armes, Forge d'Eitri, Fonte du minerai), en %. */
  private craftBonus(p: Player, def: { weapon?: unknown }): number {
    return def.weapon ? p.passives.craftPct.weapon : p.passives.craftPct.armor;
  }

  /** Composants et monnaie présents ? */
  private hasCost(p: Player, materials: ReadonlyArray<{ item: string; quantity: number }>, currency: number): "ok" | "not_enough_materials" | "not_enough_currency" {
    for (const m of materials) if (countItem(p.data, m.item) < m.quantity) return "not_enough_materials";
    if (p.data.currency < currency) return "not_enough_currency";
    return "ok";
  }

  private payCost(p: Player, materials: ReadonlyArray<{ item: string; quantity: number }>, currency: number): void {
    for (const m of materials) removeItems(p.data, m.item, m.quantity);
    p.data.currency -= currency;
    p.selfDirty = true;
    p.inventoryDirty = true;
  }

  /** Un objet de l'inventaire ou porté a changé : instance remplacée partout, stats recalculées. */
  private itemChanged(p: Player, item: ItemInstance): void {
    replaceOwnedItem(p.data, item);
    this.refreshStats(p);
    p.inventoryDirty = true;
  }

  /** Fabrication : composants (+ éclats d'étoile) et monnaie consommés ; réussite = objet sans affixe. */
  craft(playerId: EntityId, recipeId: string, stars: number, element?: Element): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    const recipe = RECIPES_BY_ID.get(recipeId);
    if (recipe?.potion) return this.craftPotion(p, recipe, stars, element);
    const def = recipe ? equipmentDef(recipe.item) : undefined;
    if (!recipe || !def || !recipeAccepts(recipe, def, stars, element)) return "invalid_item";
    if (recipe.minLevel > p.data.level) return "not_unlocked";
    const materials = [...recipe.materials];
    if (stars > 0) materials.push({ item: "star_shard", quantity: stars });
    if (element) materials.push({ item: FORGE_ELEMENT_STONES[element]!, quantity: 1 });
    const cost = this.hasCost(p, materials, recipe.currency);
    if (cost !== "ok") return cost;
    if (!canHold(p.data, [createItem(def.id)])) return "inventory_full";
    this.payCost(p, materials, recipe.currency);
    const a = p.stats.attributes;
    const chance = rollCraftChance(def, p.data.level, a.dex, a.luk, stars, !!element, this.rng, this.craftBonus(p, def));
    if (this.rng() * 100 >= chance) {
      this.outbox.push({ to: p.id, msg: { t: "craft_result", recipe: recipe.id, success: false, chance } });
      return "ok";
    }
    const base = createItem(def.id, { slotted: recipe.slotted });
    const state = equipState(base);
    if (stars > 0) state.stars = stars;
    if (element) state.element = element;
    // 2.16 : toute arme forgée sans emplacement d'âme porte le nom de son forgeron.
    if (def.weapon && !recipe.slotted) state.crafter = p.name;
    const item = rebuild(base, state);
    addItems(p.data, [item]);
    if (p.data.job === "smith") this.addForgePoints(p, craftPoints(def.weapon ? def.weapon.level : def.tier));
    this.outbox.push({ to: p.id, msg: { t: "craft_result", recipe: recipe.id, success: true, chance, item } });
    return "ok";
  }

  /** Points au classement des forgerons (2.16). */
  private addForgePoints(p: Player, points: number): void {
    p.data.forgePoints += points;
    this.forgeRanking.set(p.name, p.data.forgePoints);
  }

  /** Classement des forgerons (2.16) : réponse à `forge_ranking`. */
  forgeRankingFor(playerId: EntityId): ServerMessage | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    return { t: "forge_ranking", entries: this.forgeRanking.top(), points: p.data.forgePoints };
  }

  /** Raffinage d'un objet de l'inventaire ou porté : au-delà du sûr, un échec le détruit. */
  refine(playerId: EntityId, uid: string): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    const owned = findOwnedItem(p.data, uid);
    const def = owned ? equipmentDef(owned.item.def) : undefined;
    if (!owned || !def) return "invalid_item";
    const state = equipState(owned.item);
    if (state.refine >= REFINE.maxLevel) return "invalid_item";
    const table = refineTable(def);
    const cost = this.hasCost(p, [{ item: table.material, quantity: 1 }], table.currency);
    if (cost !== "ok") return cost;
    this.payCost(p, [{ item: table.material, quantity: 1 }], table.currency);
    const target = state.refine + 1;
    const safeBonus = p.data.job === "smith" ? SMITH_SAFE_REFINE_BONUS : 0;
    if (rollRefine(def, state.refine, this.rng, safeBonus) === "break") {
      destroyOwnedItem(p.data, uid);
      this.refreshStats(p);
      this.outbox.push({ to: p.id, msg: { t: "refine_result", item: uid, name: owned.item.name, success: false, refine: state.refine, destroyed: true } });
      if (target >= REFINE.announceBreakFrom) {
        this.announcements.push({ t: "announce", kind: "refine_break", player: p.name, item: owned.item.name, refine: target });
      }
      return "ok";
    }
    state.refine = target;
    this.itemChanged(p, rebuild(owned.item, state));
    this.outbox.push({ to: p.id, msg: { t: "refine_result", item: uid, name: owned.item.name, success: true, refine: target, destroyed: false } });
    if (target === REFINE.maxLevel) this.announcements.push({ t: "announce", kind: "refine_success", player: p.name, item: owned.item.name, refine: target });
    if (target === REFINE.maxLevel && p.data.job === "smith") this.addForgePoints(p, FORGE_RANKING.refineMaxPoints);
    return "ok";
  }

  /** « Forger les affixes » : tire de 1 à 3 affixes, une seule fois par objet. */
  forgeAffix(playerId: EntityId, uid: string): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    const owned = findOwnedItem(p.data, uid);
    const def = owned ? equipmentDef(owned.item.def) : undefined;
    if (!owned || !def || !owned.item.equip || !canForgeAffixes(owned.item.equip.affixes)) return "invalid_item";
    const { currency, materials } = owned.item.equip.affixCost;
    const cost = this.hasCost(p, materials, currency);
    if (cost !== "ok") return cost;
    this.payCost(p, materials, currency);
    const state = equipState(owned.item);
    const a = p.stats.attributes;
    state.affixes = forgeAffixes(def, a.dex, a.luk, this.rng);
    const item = rebuild(owned.item, state);
    this.itemChanged(p, item);
    this.outbox.push({ to: p.id, msg: { t: "affix_result", item } });
    return "ok";
  }

  /** Enchâsse une âme de l'inventaire dans le premier emplacement libre d'un objet (définitif). */
  insertSoul(playerId: EntityId, soulUid: string, itemUid: string): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    const soulItem = p.data.inventory.find((i) => i.uid === soulUid);
    const soulDef = soulItem ? ITEMS_BY_ID.get(soulItem.def) : undefined;
    const owned = findOwnedItem(p.data, itemUid);
    const def = owned ? equipmentDef(owned.item.def) : undefined;
    if (!soulItem || soulDef?.kind !== "soul" || !owned || !def || !soulFits(soulDef, def)) return "invalid_item";
    const state = equipState(owned.item);
    const free = state.souls.indexOf(null);
    if (free < 0) return "invalid_item";
    state.souls[free] = soulDef.id;
    consumeOne(p.data, soulUid);
    this.itemChanged(p, rebuild(owned.item, state));
    return "ok";
  }

  /** Recycle `quantity` unités d'un objet de l'inventaire contre la moitié de sa valeur. */
  salvage(playerId: EntityId, uid: string, quantity: number): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    const idx = p.data.inventory.findIndex((i) => i.uid === uid);
    const item = p.data.inventory[idx];
    if (!item || !Number.isInteger(quantity) || quantity < 1 || quantity > item.quantity) return "invalid_item";
    // Bagou : le recyclage rapporte plus (Overcharge de Ragnarok).
    const currency = Math.floor((salvageValue(item, quantity) * (100 + p.passives.currencyPct)) / 100);
    item.quantity -= quantity;
    if (item.quantity <= 0) p.data.inventory.splice(idx, 1);
    p.data.currency += currency;
    p.selfDirty = true;
    p.inventoryDirty = true;
    this.outbox.push({ to: p.id, msg: { t: "salvage_result", currency } });
    return "ok";
  }

  /** PNJ de ce rôle à `NPC.range` au plus du joueur, dans cette zone. */
  private npcNear(p: Player, role: NpcRole): boolean {
    return this.zone.npcs.some((n) => n.role === role && distance(n.pos, p.pos) <= NPC.range);
  }

  /** Coffre : déposer (`deposit`) ou reprendre `quantity` unités d'un objet, près du gardien. */
  storageTransfer(playerId: EntityId, dir: "deposit" | "withdraw", uid: string, quantity: number): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    if (!this.npcNear(p, "storage")) return "too_far";
    const result = dir === "deposit" ? depositItem(p.data, uid, quantity) : withdrawItem(p.data, uid, quantity);
    if (result !== "ok") return result;
    p.inventoryDirty = true;
    p.storageDirty = true;
    return "ok";
  }

  /** Chariot (2.16) : ranger (`put`) ou sortir (`take`) `quantity` unités d'un objet, partout hors combat. */
  cartTransfer(playerId: EntityId, dir: "put" | "take", uid: string, quantity: number): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    if (this.isInCombat(p)) return "in_combat";
    if (dir === "put" && cartSlotsOf(p.data) === 0) return "not_unlocked";
    const result = dir === "put" ? cartPutItem(p.data, uid, quantity) : cartTakeItem(p.data, uid, quantity);
    if (result !== "ok") return result;
    p.inventoryDirty = true;
    p.cartDirty = true;
    return "ok";
  }

  /** Prendre les quêtes du jour auprès de la messagère : les victoires comptent, l'automatisation démarre. */
  takeQuests(playerId: EntityId): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "quest_not_done";
    if (p.respawnAt !== null) return "dead";
    if (!this.npcNear(p, "quests")) return "too_far";
    if (ensureQuests(p.data, this.now())) p.selfDirty = true;
    if (!currentQuest(p.data)) return "quest_not_done";
    p.data.quests.taken = true;
    this.startQuestAuto(p);
    return "ok";
  }

  /** Relancer (ou couper) l'automatisation des quêtes, de n'importe où. */
  setQuestAuto(playerId: EntityId, enabled: boolean): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "quest_not_done";
    if (!enabled) {
      this.stopQuestAuto(p, "quest_auto off");
      return "ok";
    }
    const was = p.data.quests.auto;
    let result: SkillResult = "ok";
    if (p.respawnAt !== null) result = "dead";
    else {
      if (ensureQuests(p.data, this.now())) p.selfDirty = true;
      if (!p.data.quests.taken) result = "quests_not_taken";
      else if (!currentQuest(p.data)) result = "quest_not_done";
    }
    this.log(`quête auto : reprise demandée par ${this.questDiag(p)} (déjà active : ${was}) → ${result}`);
    if (result !== "ok") return result;
    this.startQuestAuto(p);
    return "ok";
  }

  private startQuestAuto(p: Player): void {
    p.data.quests.auto = true;
    p.questWatch = null;
    p.moveToPath = null;
    p.autoPath = null;
    p.autoTarget = null;
    p.manualUntilTick = this.tick;
    p.selfDirty = true;
  }

  /** Rendre une quête journalière terminée, près du donneur de quêtes. */
  claimQuest(playerId: EntityId, questId: string): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "quest_not_done";
    if (p.respawnAt !== null) return "dead";
    if (!this.npcNear(p, "quests")) return "too_far";
    if (ensureQuests(p.data, this.now())) p.selfDirty = true;
    const q = p.data.quests.list.find((x) => x.id === questId);
    if (!q || q.claimed || q.kills < questTarget(q.monsterType, q.level)) return "quest_not_done";
    const reward = questReward(q);
    const items = [createItem(reward.item.item, { quantity: reward.item.quantity })];
    if (!canHold(p.data, items)) return "inventory_full";
    q.claimed = true;
    p.data.currency += reward.currency;
    const { received } = addItems(p.data, items);
    p.inventoryDirty = true;
    this.grantXp(p, reward.xp);
    this.grantJobXp(p, reward.jobXp);
    this.outbox.push({
      to: p.id,
      msg: { t: "quest_reward", quest: q.id, currency: reward.currency, xp: reward.xp, jobXp: reward.jobXp, items: received },
    });
    return "ok";
  }

  raiseAttribute(playerId: EntityId, attribute: Attribute, amount: number): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "not_enough_points";
    const result = raiseAttribute(p.data, attribute, amount);
    if (result !== "ok") return result;
    this.refreshStats(p);
    return "ok";
  }

  /** S'asseoir (régénération doublée) ou se lever. S'asseoir est refusé en combat. */
  sit(playerId: EntityId, sitting: boolean): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (p.respawnAt !== null) return "dead";
    if (!sitting) {
      this.standUp(p);
      return "ok";
    }
    if (this.isInCombat(p)) return "in_combat";
    this.sitDown(p);
    return "ok";
  }

  private sitDown(p: Player): void {
    if (p.sitting) return;
    p.sitting = true;
    p.casting = null;
    // La prochaine régénération arrive au plus tard un intervalle assis plus tard.
    p.nextRegenAt = Math.min(p.nextRegenAt, this.time + REGEN.sittingIntervalMs / 1000);
    p.selfDirty = true;
  }

  private standUp(p: Player): void {
    if (!p.sitting) return;
    p.sitting = false;
    p.selfDirty = true;
  }

  // -------------------------------------------------------------------------
  // Échoppe de joueur (contrat 2.17)
  // -------------------------------------------------------------------------

  /** Vrai si l'échoppe du joueur est ouverte. */
  isVending(playerId: EntityId): boolean {
    return !!this.players.get(playerId)?.data.vending;
  }

  /** Lignes d'une échoppe telles que vues par un acheteur (objet de l'inventaire, quantité en vente). */
  private vendingEntries(p: Player): VendingEntry[] {
    const out: VendingEntry[] = [];
    for (const e of p.data.vending?.entries ?? []) {
      const item = p.data.inventory.find((i) => i.uid === e.uid);
      if (item) out.push({ item: { ...structuredClone(item), quantity: e.quantity }, price: e.price });
    }
    return out;
  }

  private vendingState(p: Player): VendingState {
    const v = p.data.vending!;
    return { title: v.title, entries: this.vendingEntries(p), sales: structuredClone(v.sales), earned: v.earned };
  }

  /** Ouvre l'échoppe : assis sur place, auto-combat et quêtes automatiques coupés. */
  vendOpen(playerId: EntityId, rawTitle: string, entries: ReadonlyArray<{ item: string; quantity: number; price: number }>): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (p.respawnAt !== null) return "dead";
    if (p.data.vending) return "vending";
    if (this.isInCombat(p)) return "in_combat";
    const title = normalizeText(rawTitle, 1, VENDING.titleMax);
    if (title === null || entries.length < 1 || entries.length > VENDING.slots) return "invalid_item";
    const seen = new Set<string>();
    for (const e of entries) {
      const item = p.data.inventory.find((i) => i.uid === e.item);
      if (!item || seen.has(e.item)) return "invalid_item";
      if (!Number.isInteger(e.quantity) || e.quantity < 1 || e.quantity > item.quantity) return "invalid_item";
      if (!Number.isInteger(e.price) || e.price < 1 || e.price > VENDING.priceMax) return "invalid_item";
      seen.add(e.item);
    }
    const near = (pos: Vec2) => distance(pos, p.pos) < VENDING.clearance;
    if (this.zone.npcs.some((n) => near(n.pos)) || this.zone.gates.some((g) => near(g.center))) return "too_close";
    for (const o of this.players.values()) {
      if (o !== p && o.data.vending && near(o.pos)) return "too_close";
    }
    this.stopQuestAuto(p, "échoppe");
    if (p.data.autoCombat.enabled) this.setAutoEnabled(p.id, false);
    p.moveToPath = null;
    p.moveQueue = [];
    this.cancelCast(p);
    p.supportQueue = [];
    p.data.vending = {
      title,
      entries: entries.map((e) => ({ uid: e.item, quantity: e.quantity, price: e.price })),
      sales: [],
      earned: 0,
    };
    this.sitDown(p);
    p.selfDirty = true;
    this.log(`échoppe : ${p.name} (${p.id}) ouvre « ${title} » (${entries.length} lignes) en ${this.zone.info.id} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)})`);
    return "ok";
  }

  /** Ferme son échoppe (bouton). */
  vendClose(playerId: EntityId): SkillResult {
    const p = this.players.get(playerId);
    if (!p?.data.vending) return "not_vending";
    this.closeVending(p, "closed");
    return "ok";
  }

  /** Ferme l'échoppe et prévient vendeur et acheteurs qui l'avaient ouverte. */
  private closeVending(p: Player, reason: "closed" | "sold_out" | "died"): void {
    if (!p.data.vending) return;
    p.data.vending = undefined;
    this.standUp(p);
    p.selfDirty = true;
    const msg: PrivateMessage = { t: "vend_closed", vendor: p.id, reason };
    this.outbox.push({ to: p.id, msg });
    for (const buyer of this.browsers.get(p.id) ?? []) this.outbox.push({ to: buyer, msg });
    this.browsers.delete(p.id);
    this.log(`échoppe : ${p.name} (${p.id}) fermée (${reason})${p.offline ? " hors ligne" : ""}`);
    // Vendeur hors ligne : il quitte le monde (la passerelle le retire et le sauvegarde).
    if (p.offline) this.departures.push(p.id);
  }

  /** Vendeur visible par l'acheteur : échoppe ouverte, vivant, même zone, à portée. */
  private vendorFor(b: Player, vendorId: EntityId): Player | "invalid_target" | "too_far" {
    const v = this.players.get(vendorId);
    if (!v || v === b || !v.data.vending || v.respawnAt !== null) return "invalid_target";
    if (distance(v.pos, b.pos) > VENDING.range) return "too_far";
    return v;
  }

  /** Voir une échoppe : réponse `vend_shop`. */
  vendBrowse(playerId: EntityId, vendorId: EntityId): SkillResult {
    const b = this.players.get(playerId);
    if (!b) return "invalid_target";
    const v = this.vendorFor(b, vendorId);
    if (typeof v === "string") return v;
    this.sendShop(b, v);
    return "ok";
  }

  private sendShop(b: Player, v: Player): void {
    let set = this.browsers.get(v.id);
    if (!set) this.browsers.set(v.id, (set = new Set()));
    set.add(b.id);
    this.outbox.push({ to: b.id, msg: { t: "vend_shop", vendor: v.id, title: v.data.vending!.title, entries: this.vendingEntries(v) } });
  }

  /**
   * Achat en échoppe : tout ou rien. L'objet acheté prend toujours un nouvel uid (aucune collision de clé
   * entre les sauvegardes des deux personnages). La passerelle sauvegarde ensuite acheteur et vendeur ensemble.
   */
  vendBuy(playerId: EntityId, vendorId: EntityId, uid: string, quantity: number, price: number, nowMs: number = this.now()): SkillResult {
    const b = this.players.get(playerId);
    if (!b) return "invalid_target";
    if (b.respawnAt !== null) return "dead";
    if (b.data.vending) return "vending";
    const v = this.vendorFor(b, vendorId);
    if (typeof v === "string") return v;
    const shop = v.data.vending!;
    const entry = shop.entries.find((e) => e.uid === uid);
    const idx = v.data.inventory.findIndex((i) => i.uid === uid);
    const stack = v.data.inventory[idx];
    if (!entry || !stack || !Number.isInteger(quantity) || quantity < 1 || quantity > entry.quantity || quantity > stack.quantity || price !== entry.price) {
      return "invalid_item";
    }
    const cost = price * quantity;
    if (cost > b.data.currency) return "not_enough_currency";
    const bought: ItemInstance = { ...structuredClone(stack), uid: newItemUid(), quantity };
    if (!canHold(b.data, [bought])) return "inventory_full";
    // Échange.
    if (quantity === stack.quantity) v.data.inventory.splice(idx, 1);
    else stack.quantity -= quantity;
    addItems(b.data, [bought]);
    b.data.currency -= cost;
    v.data.currency += cost;
    entry.quantity -= quantity;
    if (entry.quantity <= 0) shop.entries = shop.entries.filter((e) => e !== entry);
    const sale = { buyer: b.name, name: stack.name, quantity, price, at: nowMs };
    shop.sales.push(sale);
    if (shop.sales.length > VENDING.salesMax) shop.sales.splice(0, shop.sales.length - VENDING.salesMax);
    shop.earned += cost;
    b.selfDirty = b.inventoryDirty = true;
    v.selfDirty = v.inventoryDirty = true;
    this.outbox.push({ to: v.id, msg: { t: "vend_sold", sale: { ...sale } } });
    this.log(`échoppe : ${b.name} (${b.id}) achète ${quantity} × ${stack.name} à ${v.name} (${v.id}) pour ${cost}`);
    if (shop.entries.length === 0) this.closeVending(v, "sold_out");
    else this.sendShop(b, v);
    return "ok";
  }

  /** Passe un vendeur en ligne ou hors ligne (la passerelle le garde dans le monde sans connexion). */
  setOffline(playerId: EntityId, offline: boolean): void {
    const p = this.players.get(playerId);
    if (p) p.offline = offline;
  }

  /** Vendeurs hors ligne dont l'échoppe vient de fermer : à retirer du monde et sauvegarder. */
  drainDepartures(): EntityId[] {
    const out = this.departures;
    this.departures = [];
    return out;
  }

  // -------------------------------------------------------------------------
  // Simulation
  // -------------------------------------------------------------------------

  /** Un tick de simulation (pas fixe de `TICK_SECONDS`). */
  step(): void {
    const dt = TICK_SECONDS;
    this.time += dt;
    this.tick++;

    for (const p of this.players.values()) {
      this.updatePlayer(p, dt);
      // Entrer dans une porte (et non y rester) fait changer de zone ; un joueur K.O. ne passe pas.
      const gate = p.respawnAt === null && !p.data.vending ? gateAt(this.zone, p.pos) : undefined;
      if (gate && p.onGate !== gate.id) this.transfers.push({ playerId: p.id, gate });
      p.onGate = gate?.id ?? null;
    }
    for (const m of this.monsters.values()) {
      if (m.respawnAt !== null) {
        if (this.time >= m.respawnAt) this.respawnMonster(m);
        continue;
      }
      this.updateMonster(m, dt);
    }
    this.updateRift();
    for (const c of [...this.companions.values()]) this.updateCompanion(c);
    for (const p of this.players.values()) this.updateHomun(p);
    this.updateTraps();
    this.updateGrounds();
    // `self` porte `inCombat` et la cible de l'auto-combat : le renvoyer quand ils changent.
    for (const p of this.players.values()) {
      if (p.autoTarget !== p.sentAutoTarget || this.isInCombat(p) !== p.sentInCombat) p.selfDirty = true;
    }
  }

  /** `nowMs` = horloge serveur, pour la fin des affaiblissements. */
  snapshot(nowMs: number = Date.now()): EntityState[] {
    const toServerTime = (t: number) => Math.round(nowMs + (t - this.time) * 1000);
    const out: EntityState[] = [];
    for (const p of this.players.values()) {
      out.push({
        id: p.id,
        kind: "player",
        name: p.name,
        pos: { x: round3(p.pos.x), y: round3(p.pos.y) },
        facing: round3(p.facing),
        hp: p.respawnAt !== null ? 0 : Math.ceil(p.hp),
        maxHp: this.maxHpOf(p),
        level: p.data.level,
        job: p.data.job,
        ...(p.spheres > 0 ? { spheres: p.spheres } : {}),
        ...(this.isHidden(p) ? { hidden: true as const } : {}),
        ...(p.casting ? { casting: { skill: p.casting.skill.id, until: toServerTime(p.casting.until) } } : {}),
        ...(p.sitting ? { sitting: true as const } : {}),
        ...(cartSlotsOf(p.data) > 0 ? { cart: true as const } : {}),
        ...(p.data.vending ? { vending: p.data.vending.title } : {}),
        ...(p.offline ? { offline: true as const } : {}),
        ...this.ailmentsState(p, toServerTime),
      });
    }
    for (const c of this.companions.values()) {
      out.push({
        id: c.id,
        kind: "companion",
        name: "Plante carnivore",
        pos: { x: round3(c.pos.x), y: round3(c.pos.y) },
        facing: round3(c.facing),
        hp: 1,
        maxHp: 1,
        level: 0,
        owner: c.owner,
        companionType: c.type,
      });
    }
    for (const h of this.homuns.values()) {
      const owner = this.players.get(h.owner);
      const data = owner?.data.homun;
      if (!owner || !data) continue;
      out.push({
        id: h.id,
        kind: "companion",
        name: homunName(data),
        pos: { x: round3(h.pos.x), y: round3(h.pos.y) },
        facing: round3(h.facing),
        hp: Math.max(0, Math.floor(data.hp)),
        maxHp: this.homunStatsOf(owner, data).maxHp,
        level: data.level,
        owner: h.owner,
        companionType: "homunculus",
        homun: { species: data.species, evolved: data.evolved },
      });
    }
    for (const t of this.traps.values()) {
      out.push({
        id: t.id,
        kind: "trap",
        name: t.skill.name,
        pos: { x: round3(t.pos.x), y: round3(t.pos.y) },
        facing: 0,
        hp: 1,
        maxHp: 1,
        level: t.level,
        owner: t.owner,
        trapSkill: t.skill.id,
      });
    }
    for (const g of this.grounds.values()) {
      out.push({
        id: g.id,
        kind: "ground",
        name: g.skill.name,
        pos: { x: round3(g.pos.x), y: round3(g.pos.y) },
        facing: 0,
        hp: 1,
        maxHp: 1,
        level: g.level,
        owner: g.owner,
        ground: { type: g.type, skill: g.skill.id, radius: g.radius },
      });
    }
    for (const g of this.zone.gates) {
      out.push({
        id: `gate${g.id}`,
        kind: "gate",
        name: `Vers ${g.toName ?? g.to}`,
        pos: { x: round3(g.center.x), y: round3(g.center.y) },
        facing: 0,
        hp: 1,
        maxHp: 1,
        level: 0,
        gateTo: g.to,
      });
    }
    for (const n of this.zone.npcs) {
      out.push({
        id: n.id,
        kind: "npc",
        name: n.name,
        pos: { x: round3(n.pos.x), y: round3(n.pos.y) },
        facing: Math.PI / 2,
        hp: 1,
        maxHp: 1,
        level: 0,
        npcRole: n.role,
      });
    }
    for (const m of this.monsters.values()) {
      out.push({
        id: m.id,
        kind: "monster",
        name: m.type.name,
        pos: { x: round3(m.pos.x), y: round3(m.pos.y) },
        facing: round3(m.facing),
        hp: m.hp,
        maxHp: m.maxHp,
        level: m.type.level,
        monsterType: m.type.id,
        taggedBy: m.taggedBy,
        ...(m.hidden ? { hidden: true as const } : {}),
        ...(m.escortOf ? { escortOf: m.escortOf } : {}),
        ...(m.rift ? { rift: true as const } : {}),
        ...(m.debuffs.length > 0
          ? { debuffs: m.debuffs.map((d) => ({ skill: d.skill, stat: d.stat, pct: d.pct, until: toServerTime(d.until) })) }
          : {}),
        ...this.ailmentsState(m, toServerTime),
      });
    }
    return out;
  }

  /** États actifs tels qu'envoyés dans l'instantané (absent = aucun). */
  private ailmentsState(e: Player | Monster, toServerTime: (t: number) => number): Pick<EntityState, "ailments"> {
    const list: NonNullable<EntityState["ailments"]> = [];
    for (const [ailment, a] of e.ailments) {
      if (a.until <= this.time) continue;
      list.push({ ailment, until: toServerTime(a.until), ...(a.source ? { source: a.source } : {}) });
    }
    return list.length > 0 ? { ailments: list } : {};
  }

  drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /** Changements de zone demandés depuis le dernier appel. */
  drainTransfers(): ZoneTransfer[] {
    const out = this.transfers;
    this.transfers = [];
    return out;
  }

  drainOutbox(): Array<{ to: EntityId; msg: PrivateMessage }> {
    const out = this.outbox;
    this.outbox = [];
    return out;
  }

  /** Messages à toute la zone (état des boss, victoire MVP) depuis le dernier appel. */
  drainZoneMessages(): ZoneMessage[] {
    const out = this.zoneMessages;
    this.zoneMessages = [];
    return out;
  }

  /** Annonces à tout le serveur (raffinage) depuis le dernier appel. */
  drainAnnouncements(): Announcement[] {
    const out = this.announcements;
    this.announcements = [];
    return out;
  }

  // -------------------------------------------------------------------------
  // Joueurs
  // -------------------------------------------------------------------------

  private updatePlayer(p: Player, dt: number): void {
    // 1. Un `move` par tick, acquitté même s'il est sans effet (mort).
    const move = p.moveQueue.shift();
    let manualMoved = false;
    if (move) {
      p.ackSeq = move.seq;
      const moving = move.dir.x !== 0 || move.dir.y !== 0;
      const held = this.incapacitated(p) || this.hasAilment(p, "root");
      if (moving && p.respawnAt === null && !held && !p.data.vending && !this.hasFlag(p, "immobile") && !(this.isHidden(p) && !p.hiddenMove)) {
        // Confusion : une seconde sur deux, le pas part au hasard.
        const dir = this.confusedDir(p) ?? move.dir;
        p.pos = stepMovement(this.zone.info, p.pos, dir);
        p.facing = Math.atan2(dir.y, dir.x);
        manualMoved = true;
        // Se déplacer annule l'incantation et relève le joueur.
        this.cancelCast(p);
        this.standUp(p);
      }
      if (moving) {
        this.stopQuestAuto(p, `déplacement clavier (${move.dir.x.toFixed(2)}, ${move.dir.y.toFixed(2)}) seq ${move.seq}`);
        p.manualUntilTick = this.tick + config.player.autoResumeTicks;
        p.moveToPath = null;
        p.autoPath = null;
      } else {
        // Arrêt explicite : l'auto-combat reprend aussitôt.
        p.manualUntilTick = this.tick;
      }
    }

    if (p.data.quests.auto) this.watchQuestAuto(p);

    // Heure de bonus (2.24) : remise à zéro du jour vérifiée une fois par seconde ; décompte allumée et connecté.
    if (this.tick % SERVER_TICK_HZ === 0 && ensureDaily(p.data, this.now())) p.selfDirty = true;
    const daily = p.data.daily;
    if (daily.bonusActive && !p.offline) {
      daily.bonusMs -= dt * 1000;
      if (daily.bonusMs <= 0) {
        daily.bonusMs = 0;
        daily.bonusActive = false;
        p.selfDirty = true;
      }
    }

    if (p.respawnAt !== null) {
      if (this.time >= p.respawnAt) this.respawnPlayer(p);
      return;
    }

    // Renforts expirés ; passives « PV bas » qui changent d'état.
    const before = p.buffs.length;
    p.buffs = p.buffs.filter((b) => b.until > this.time);
    const lowHp = this.lowHpNow(p);
    if (p.buffs.length !== before || lowHp !== p.lowHpActive) this.refreshStats(p);
    this.tickHots(p);
    this.expirePlayerStates(p);
    this.tickAilments(p);

    // Régénération naturelle de Ragnarok : toutes les 6 s debout, 3 s assis, même en combat ;
    // aucune sous poison ou saignement.
    const maxHp = this.maxHpOf(p);
    if (this.time >= p.nextRegenAt) {
      if (p.hp < maxHp && !this.hasAilment(p, "poison") && !this.hasAilment(p, "bleeding")) {
        // Souffle de l'ours : régénération en plus, fixe et en part des PV max.
        const skillRegen = p.passives.regenFlat + Math.floor((maxHp * p.passives.regenPermil) / 1000);
        const regen = Math.floor((regenAmount(p.stats.attributes.vit, maxHp) * (100 + p.souls.hpRegenPct)) / 100) + skillRegen;
        p.hp = Math.min(maxHp, p.hp + Math.max(1, regen));
      }
      p.nextRegenAt = this.time + (p.sitting ? REGEN.sittingIntervalMs : REGEN.intervalMs) / 1000;
    }
    if (p.hp > maxHp) p.hp = maxHp;

    // Échoppe ouverte : assis, rien d'autre (ni potion automatique, ni auto-combat).
    if (p.data.vending) return;

    this.autoPotion(p, maxHp);
    this.autoCure(p);
    this.autoBuffPotion(p);

    // Étourdi, gelé, pétrifié, endormi : rien d'autre (l'auto-combat attend).
    if (this.incapacitated(p)) return;

    // Incantation : rien d'autre tant qu'elle dure ; à son terme, la compétence part.
    if (p.casting) {
      if (this.time >= p.casting.until) this.finishCast(p);
      return;
    }

    if (p.supportQueue.length > 0) {
      this.runSupportQueue(p);
      if (p.casting) return;
    }

    if (manualMoved) return;
    if (p.moveToPath) {
      this.standUp(p);
      if (this.hasFlag(p, "immobile") || this.hasAilment(p, "root") || (this.isHidden(p) && !p.hiddenMove)) return;
      this.followPath(p, p.moveToPath, this.playerSpeed(p), dt);
      if (p.moveToPath.length === 0) p.moveToPath = null;
      return;
    }
    if (p.data.quests.auto && this.tick >= p.manualUntilTick) {
      this.questAutoAct(p, dt);
      return;
    }
    if (p.data.autoCombat.enabled && this.tick >= p.manualUntilTick) {
      this.autoAct(p, dt);
      return;
    }
    // Riposte en jeu manuel (2.24) : sans ordre en cours, le joueur frappe le monstre qui l'attaque.
    if (
      !p.data.autoCombat.enabled &&
      p.data.autoCombat.config.retaliate !== false &&
      this.tick >= p.manualUntilTick &&
      this.tick - p.manualSkillTick > config.player.autoResumeTicks
    ) {
      const attacker = this.nearestAttacker(p);
      if (attacker) this.autoAct(p, dt, attacker);
      else if (p.autoTarget !== null) {
        p.autoTarget = null;
        p.autoPath = null;
      }
    }
  }

  /** Monstre vivant le plus proche qui attaque le joueur (hors boss et serviteurs), ou null. */
  private nearestAttacker(p: Player): Monster | null {
    let best: Monster | null = null;
    for (const m of this.monsters.values()) {
      if (!this.isAlive(m) || m.aggroTarget !== p.id || this.isBossKind(m)) continue;
      if ((p.unreachable.get(m.id) ?? 0) > this.time) continue;
      if (!best || distance(p.pos, m.pos) < distance(p.pos, best.pos)) best = m;
    }
    return best;
  }

  /**
   * Plume de Huginn (2.24, Fly Wing) : téléporte au hasard dans la zone, hors ville. Les monstres qui le
   * poursuivaient le perdent ; la zone de chasse en rayon (ou le point d'ancrage) se recentre sur l'arrivée.
   */
  private flyWing(p: Player, uid: string): SkillResult {
    if (this.zone.monsterSpawns.length === 0) return "conditions";
    if (this.hasFlag(p, "immobile") || this.hasAilment(p, "root")) return "conditions";
    consumeOne(p.data, uid);
    p.inventoryDirty = true;
    this.cancelCast(p);
    this.standUp(p);
    p.pos = this.randomBossSpot();
    p.moveToPath = null;
    p.autoPath = null;
    p.autoTarget = null;
    p.huntCenter = { ...p.pos };
    p.idleSince = null;
    p.onGate = gateAt(this.zone, p.pos)?.id ?? null;
    for (const m of this.monsters.values()) if (m.aggroTarget === p.id) this.loseTarget(m);
    p.selfDirty = true;
    return "ok";
  }

  /**
   * Plume de Huginn automatique (2.24) : en chasse « toute la zone », sans cible à `FLY_WING_AUTO.sightTiles` tuiles
   * depuis `flyWingAfterSec` s, utilise une plume de l'inventaire. Vrai si le joueur vient d'être téléporté.
   */
  private autoFlyWing(p: Player, target: Monster | null): boolean {
    const cfg = p.data.autoCombat.config;
    const near = !!target && (target.aggroTarget === p.id || distance(p.pos, target.pos) <= FLY_WING_AUTO.sightTiles);
    if (near || p.resting || p.data.quests.auto || cfg.hunt.mode !== "zone" || !cfg.flyWingAfterSec) {
      p.idleSince = null;
      return false;
    }
    p.idleSince ??= this.time;
    if (this.time - p.idleSince < cfg.flyWingAfterSec) return false;
    p.idleSince = this.time;
    const wing = p.data.inventory.find((i) => i.def === FLY_WING_ITEM);
    return !!wing && this.flyWing(p, wing.uid) === "ok";
  }

  /** Coupe l'automatisation des quêtes (action active du joueur). */
  stopQuestAuto(p: Player, reason: string): void {
    if (!p.data.quests.auto) return;
    this.log(`quête auto : arrêt pour ${this.questDiag(p)} : ${reason}`);
    p.data.quests.auto = false;
    p.questWatch = null;
    p.questHunt = null;
    p.autoTarget = null;
    p.autoPath = null;
    p.selfDirty = true;
  }

  /** État utile au diagnostic de l'automatisation des quêtes, sur une ligne. */
  private questDiag(p: Player): string {
    const q = currentQuest(p.data);
    const quest = q ? `${q.monsterType} ${q.kills}/${questTarget(q.monsterType, q.level)}` : "aucune";
    return `${p.name} (${p.id}) zone ${this.zone.info.id} pos (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}) quête ${quest}`;
  }

  /**
   * Journalise une fois un blocage : automatisation active, mais ni déplacement ni victoire depuis
   * QUEST_STALL_SECONDS. Sert à comprendre une automatisation « arrêtée » qui se croit encore active.
   */
  private watchQuestAuto(p: Player): void {
    const q = currentQuest(p.data);
    const kills = q?.kills ?? -1;
    const w = p.questWatch;
    if (!w || distance(w.pos, p.pos) > 1 || w.kills !== kills || w.zone !== this.zone.info.id) {
      p.questWatch = { at: this.time, pos: { ...p.pos }, kills, zone: this.zone.info.id, reported: false };
      return;
    }
    if (w.reported || this.time - w.at < QUEST_STALL_SECONDS) return;
    w.reported = true;
    const target = p.autoTarget ? this.monsters.get(p.autoTarget) : undefined;
    const targetText = target ? `${target.type.id}@(${target.pos.x.toFixed(1)}, ${target.pos.y.toFixed(1)})` : (p.autoTarget ?? "-");
    this.log(
      `quête auto : bloquée depuis ${QUEST_STALL_SECONDS} s pour ${this.questDiag(p)} ; ` +
        `pris=${p.data.quests.taken} chasse=${p.questHunt ?? "-"} cible=${targetText} ` +
        `chemin=${p.autoPath?.length ?? "-"} moveTo=${p.moveToPath?.length ?? "-"} pv=${Math.round(p.hp)}/${this.maxHpOf(p)} ` +
        `mort=${p.respawnAt !== null} assis=${p.sitting} incante=${!!p.casting} neutralisé=${this.incapacitated(p)} ` +
        `soutien=${p.supportQueue.length} main=${Math.max(0, p.manualUntilTick - this.tick)} ticks ` +
        `autoCombat=${p.data.autoCombat.enabled} vivantsDansZone=${this.questMonstersAlive(q?.monsterType)}`,
    );
  }

  /** Monstres vivants d'un type dans la zone (diagnostic). */
  private questMonstersAlive(type: MonsterTypeId | undefined): number {
    if (!type) return 0;
    let n = 0;
    for (const m of this.monsters.values()) if (m.type.id === type && m.respawnAt === null) n++;
    return n;
  }

  /**
   * Quêtes automatisées : pour la quête en cours (la plus faible pas encore rendue), rejoindre la zone
   * du monstre par les portes et le chasser ; quête finie, revenir en ville la rendre à la messagère.
   * Toutes rendues : arrêt en ville.
   */
  private questAutoAct(p: Player, dt: number): void {
    if (ensureQuests(p.data, this.now())) p.selfDirty = true;
    const q = currentQuest(p.data);
    if (!p.data.quests.taken || !q) {
      this.stopQuestAuto(p, !p.data.quests.taken ? "quêtes plus prises (nouveau jour ?)" : "plus de quête en cours");
      return;
    }
    const done = q.kills >= questTarget(q.monsterType, q.level);
    const goalZone = done ? QUEST_GIVER_ZONE : monsterZone(q.monsterType);
    if (!goalZone) {
      this.stopQuestAuto(p, `pas de zone pour ${q.monsterType}`);
      return;
    }
    if (goalZone !== this.zone.info.id) {
      p.questHunt = null;
      const gateId = gateToward(this.zone.info.id, goalZone);
      const gate = this.zone.gates.find((g) => g.id === gateId);
      if (!gate) {
        this.stopQuestAuto(p, `pas de porte de ${this.zone.info.id} vers ${goalZone}`);
        return;
      }
      this.walkTo(p, gate.center, dt);
      return;
    }
    if (done) {
      p.questHunt = null;
      const giver = this.zone.npcs.find((n) => n.role === "quests");
      if (!giver) {
        this.stopQuestAuto(p, `pas de messagère dans ${this.zone.info.id}`);
        return;
      }
      if (distance(p.pos, giver.pos) <= NPC.range - 0.5) {
        p.autoPath = null;
        const result = this.claimQuest(p.id, q.id);
        // Sac plein ou autre refus : on rend la main plutôt que de boucler.
        if (result !== "ok") {
          this.outbox.push({ to: p.id, msg: { t: "rejected", action: "quest_claim", reason: result } });
          this.stopQuestAuto(p, `rendu refusé : ${result}`);
        } else if (!currentQuest(p.data)) {
          this.stopQuestAuto(p, "toutes les quêtes rendues");
        }
        return;
      }
      this.walkTo(p, giver.pos, dt);
      return;
    }
    p.questHunt = q.monsterType;
    this.autoAct(p, dt);
  }

  /** Marche automatique vers un point (chemin recalculé périodiquement). */
  private walkTo(p: Player, goal: Vec2, dt: number): void {
    p.autoTarget = null;
    this.standUp(p);
    if (!p.autoPath || p.autoPath.length === 0 || this.time >= p.nextRepathAt) {
      p.autoPath = findPath(this.zone.info, p.pos, goal);
      p.nextRepathAt = this.time + config.auto.repathInterval;
      if (!p.autoPath) return;
    }
    this.followPath(p, p.autoPath, this.playerSpeed(p), dt);
  }

  /**
   * Potion automatique : sous `potionBelowPct` des PV et la recharge prête, boit la potion la plus forte
   * que le joueur possède et peut utiliser. Indépendante de l'auto-combat : elle agit aussi quand le joueur
   * joue à la main, en combat comme hors combat. Comme à la main, rien tant que le soin d'une potion agit.
   */
  private autoPotion(p: Player, maxHp: number): void {
    const auto = p.data.autoCombat;
    const pct = auto.config.potionBelowPct;
    if (pct === null || this.time < p.itemCooldownUntil || this.incapacitated(p)) return;
    if (this.potionHealing(p)) return;
    if ((p.hp / maxHp) * 100 >= pct) return;
    let best: { uid: string; def: ConsumableDef } | null = null;
    for (const item of p.data.inventory) {
      const def = ITEMS_BY_ID.get(item.def);
      if (def?.kind !== "consumable" || def.minLevel > p.data.level || def.heal <= 0) continue;
      if (!best || def.heal > best.def.heal) best = { uid: item.uid, def };
    }
    if (best) this.drinkPotion(p, best.uid, best.def);
  }

  /**
   * Potion de renfort lancée (2.19) : Lancer de potion appris, receveur vivant à `POTION_THROW_RANGE` tuiles, qui
   * a le niveau requis. Pas de recharge (comme la potion bue).
   */
  private throwBuffPotion(p: Player, uid: string, def: ConsumableDef, targetId: EntityId): SkillResult {
    if (!def.buff && !def.oil) return "invalid_item";
    if (skillLevel(p.data, "potion_toss") <= 0) return "not_unlocked";
    const target = this.players.get(targetId);
    if (!target || target.respawnAt !== null || target.data.vending) return "invalid_target";
    if (this.incapacitated(p)) return "incapacitated";
    if (distance(p.pos, target.pos) > POTION_THROW_RANGE) return "out_of_range";
    if (def.minLevel > target.data.level) return "not_unlocked";
    consumeOne(p.data, uid);
    p.inventoryDirty = true;
    this.applyBuffPotion(target, def);
    return "ok";
  }

  /** Renfort d'une potion ou d'une huile (2.19) : remplace celui du même groupe. */
  private applyBuffPotion(p: Player, def: ConsumableDef): void {
    const sameGroup = (b: Buff): boolean => {
      const other = b.item ? ITEMS_BY_ID.get(b.item) : undefined;
      if (other?.kind !== "consumable") return false;
      return def.buff ? other.buff?.group === def.buff.group : !!def.oil && !!other.oil;
    };
    p.buffs = p.buffs.filter((b) => !sameGroup(b));
    if (def.buff) {
      p.buffs.push({ skill: `item:${def.id}`, item: def.id, stat: def.buff.stat, amount: def.buff.amount, until: this.time + def.buff.durationMs / 1000 });
    } else if (def.oil) {
      p.buffs.push({ skill: `item:${def.id}`, item: def.id, flag: "endow", element: def.oil.element, amount: 0, until: this.time + def.oil.durationMs / 1000 });
    }
    this.refreshStats(p);
    p.selfDirty = true;
  }

  /**
   * Potions de renfort automatiques (2.19, `AutoCombatConfig.buffPotions`) : sans potion de vitesse active, boit
   * la plus forte du sac que le joueur peut boire. Les huiles restent à la main.
   */
  private autoBuffPotion(p: Player): void {
    if (!p.data.autoCombat.config.buffPotions || this.incapacitated(p)) return;
    if (p.buffs.some((b) => b.item && b.until > this.time && b.stat === "aspdPct")) return;
    let best: { uid: string; def: ConsumableDef } | null = null;
    for (const item of p.data.inventory) {
      const def = ITEMS_BY_ID.get(item.def);
      if (def?.kind !== "consumable" || !def.buff || def.minLevel > p.data.level) continue;
      if (!best || def.buff.amount > best.def.buff!.amount) best = { uid: item.uid, def };
    }
    if (!best) return;
    consumeOne(p.data, best.uid);
    p.inventoryDirty = true;
    this.applyBuffPotion(p, best.def);
  }

  /** Vrai tant que le soin d'une potion de PV agit (une seule à la fois). */
  private potionHealing(p: Player): boolean {
    return p.hots.some((h) => h.item);
  }

  /**
   * Boit une potion : les états sont soignés d'un coup, les PV sur `POTION_HEAL_MS`, un soin par
   * `EFFECT_TICK_MS`.
   */
  private drinkPotion(p: Player, uid: string, def: ConsumableDef): void {
    // Comme dans Ragnarok, chaque point de VIT rend les potions 2 % plus efficaces ; Science des potions et
    // Distillation s'y ajoutent.
    const vitPct = 2 * p.stats.attributes.vit;
    const heal = Math.floor((def.heal * (100 + vitPct) * (100 + p.passives.potionPct)) / 10_000);
    p.itemCooldownUntil = this.time + POTION_COOLDOWN_MS / 1000;
    consumeOne(p.data, uid);
    p.selfDirty = true;
    p.inventoryDirty = true;
    if (def.cures) this.cureAilments(p, def.cures);
    if (heal > 0) {
      const ticks = Math.max(1, Math.round(POTION_HEAL_MS / EFFECT_TICK_MS));
      p.hots.push({
        skill: null,
        item: def.id,
        source: p.id,
        perTick: heal / ticks,
        carry: 0,
        ticksLeft: ticks,
        nextTickAt: this.time + EFFECT_TICK_MS / 1000,
        until: this.time + POTION_HEAL_MS / 1000,
      });
    }
  }

  private respawnPlayer(p: Player): void {
    p.respawnAt = null;
    p.hp = this.maxHpOf(p);
    p.pos = { ...this.zone.playerSpawn };
    p.moveToPath = null;
    p.autoTarget = null;
    p.autoPath = null;
    p.huntCenter = { ...p.pos };
    this.events.push({ t: "event", kind: "respawn", target: p.id });
  }

  private killPlayer(p: Player, source: EntityId): void {
    if (p.data.vending) this.closeVending(p, "died");
    p.hp = 0;
    p.respawnAt = this.time + config.player.respawnDelay;
    p.buffs = [];
    p.hots = [];
    p.casting = null;
    p.sitting = false;
    p.spheres = 0;
    p.hiddenUntil = 0;
    p.barrier = null;
    p.devotion = null;
    p.mimic = null;
    this.clearAilments(p);
    this.dismissCompanions(p.id);
    this.refreshStats(p);
    p.moveToPath = null;
    p.autoPath = null;
    p.autoTarget = null;
    p.selfDirty = true;
    this.events.push({ t: "event", kind: "death", target: p.id, source });
    for (const m of this.monsters.values()) {
      if (m.aggroTarget === p.id) this.loseTarget(m);
    }
  }

  /** Recalcule les stats (équipement, attributs, passifs, renforts en cours). */
  private refreshStats(p: Player): void {
    p.passives = passiveSet(passivesOf(p.data));
    const weapon = p.data.equipment.weapon?.equip?.weapon?.type;
    const buffs: StatBonus = {};
    for (const b of p.buffs) {
      if (!b.stat || !weaponFits(b.weapons, weapon)) continue;
      // Insensible aux ralentissements (âme) : les renforts négatifs de vitesse ne comptent pas.
      if (p.souls.slowImmune && b.amount < 0 && (b.stat === "aspdPct" || b.stat === "moveSpeedPct")) continue;
      addBonus(buffs, { [b.stat]: b.amount });
    }
    p.lowHpActive = this.lowHpNow(p);
    if (p.lowHpActive) for (const l of p.passives.lowHp) addBonus(buffs, { [l.stat]: l.amount });
    // Plumes de cygne : +3 ATK chacune.
    if (p.spheres > 0) addBonus(buffs, { atk: 3 * p.spheres });
    // Équipement en panne (contrat 2.13) : compté comme retiré tant que la panne dure.
    const worn = p.broken.size === 0 ? p.data : { ...p.data, equipment: Object.fromEntries(Object.entries(p.data.equipment).filter(([slot]) => !p.broken.has(slot as EquipSlot))) };
    p.stats = computeStats(worn, buffs, this.ailmentModifiers(p), this.forgeRanking.rankedNames());
    p.souls = wornSoulEffects(wornItems(worn));
    const maxHp = this.maxHpOf(p);
    if (p.hp > maxHp) p.hp = maxHp;
    p.selfDirty = true;
  }

  /** Sous le seuil d'une passive « PV bas » ? */
  private lowHpNow(p: Player): boolean {
    if (p.passives.lowHp.length === 0 || p.respawnAt !== null) return false;
    const pct = (p.hp / Math.max(1, p.stats.derived.maxHp)) * 100;
    return p.passives.lowHp.some((l) => pct < l.belowPct);
  }

  /** Fin des plumes, de la cachette, de la barrière et des liens de protection. */
  private expirePlayerStates(p: Player): void {
    if (p.spheres > 0 && this.time >= p.spheresUntil) {
      p.spheres = 0;
      this.refreshStats(p);
    }
    if (p.hiddenUntil > 0 && this.time >= p.hiddenUntil) {
      p.hiddenUntil = 0;
      p.selfDirty = true;
    }
    if (p.barrier && (this.time >= p.barrier.until || p.barrier.hp <= 0 || p.barrier.hits <= 0)) {
      p.barrier = null;
      p.selfDirty = true;
    }
    if (p.devotion && this.time >= p.devotion.until) p.devotion = null;
    let repaired = false;
    for (const [slot, until] of p.broken) {
      if (this.time < until) continue;
      p.broken.delete(slot);
      repaired = true;
    }
    if (repaired) this.refreshStats(p);
  }

  /** Vitesse des déplacements automatiques (auto-combat, `move_to`), renforts compris. */
  private playerSpeed(p: Player): number {
    return PLAYER_SPEED * Math.max(0.25, 1 + p.stats.derived.moveSpeedPct / 100);
  }

  private hasFlag(p: Player, flag: BuffFlag): boolean {
    return p.buffs.some((b) => b.flag === flag && b.until > this.time);
  }

  private isHidden(p: Player): boolean {
    return p.hiddenUntil > this.time;
  }

  /** Niveau d'une compétence pour ce joueur : appris par la classe active, ou donné par une âme portée. */
  levelOf(p: Player, skill: SkillDef): number {
    let level = skillLevel(p.data, skill.id);
    for (const g of p.souls.grantSkills) if (g.skill === skill.id) level = Math.max(level, g.level);
    return Math.min(level, skill.maxLevel);
  }

  /** Portée effective : attaque normale selon l'arme, bonus de portée à l'arc (Œil de l'aigle). */
  rangeOf(p: Player, skill: SkillDef, level: number): number {
    const weapon = p.stats.weapon;
    let range = skill.basic ? (weapon === "bow" ? BOW_RANGE : MELEE_RANGE) : skill.levels[level - 1]!.range;
    const usesBow = weapon === "bow" && (skill.basic || skill.levels[level - 1]!.needs.weapons?.includes("bow"));
    if (usesBow) for (const r of p.passives.rangeBonus) if (r.weapons.includes("bow")) range += r.tiles;
    return range;
  }

  /** Compétences actives de l'ordre d'auto-combat (apprises, `AUTO_SKILL_SLOTS` au plus), puis l'attaque normale. */
  autoSkillOrder(p: Player): SkillDef[] {
    const out: SkillDef[] = [];
    for (const id of p.data.autoCombat.config.skillOrder) {
      const skill = SKILLS_BY_ID.get(id);
      if (!skill || skill.basic || skill.target === "passive" || skill.chained || this.levelOf(p, skill) === 0) continue;
      if (out.includes(skill)) continue;
      out.push(skill);
      if (out.length >= AUTO_SKILL_SLOTS) break;
    }
    out.push(SKILLS_BY_ID.get(BASIC_ATTACK)!);
    return out;
  }

  // -------------------------------------------------------------------------
  // Compétences
  // -------------------------------------------------------------------------

  /** Prête : sa recharge, et le délai après lancer (sauf l'attaque normale). */
  private skillReady(p: Player, skill: SkillDef): boolean {
    if (!skill.basic && this.time < p.globalCooldownUntil) return false;
    return this.time >= (p.cooldowns.get(skill.id) ?? 0);
  }

  /** Conditions propres à la compétence (arme, bouclier, plumes, cachette…), hors cible. */
  private needsMet(p: Player, skill: SkillDef, def: SkillLevelDef): SkillResult {
    const n = def.needs;
    const weapon = p.data.equipment.weapon?.equip?.weapon?.type;
    if (n.weapons && !weaponFits(n.weapons, weapon)) return "wrong_weapon";
    if (n.shield && !p.data.equipment.shield) return "wrong_weapon";
    if (n.hidden && !this.isHidden(p)) return "conditions";
    if (n.spheres === "all" && p.spheres < 1) return "conditions";
    if (typeof n.spheres === "number" && p.spheres < n.spheres) return "conditions";
    if (n.buff && !p.buffs.some((b) => b.skill === n.buff && b.until > this.time)) return "conditions";
    if (n.raven && !p.passives.raven) return "conditions";
    if (n.potion && !this.weakestPotion(p)) return "conditions";
    // Homoncule (2.21) : Appel exige un homoncule vivant, Résurrection un homoncule mort.
    if (def.effects.some((e) => e.kind === "homun_call") && (!p.data.homun || p.data.homun.dead)) return "conditions";
    if (def.effects.some((e) => e.kind === "homun_revive") && !p.data.homun?.dead) return "conditions";
    if (n.currency && p.data.currency < n.currency) return "not_enough_currency";
    // Immobile (Égide de Hildr) : ni attaque ni compétence offensive ; caché sans bouger : seulement ce qui s'y prête.
    if (skill.target === "enemy" && this.hasFlag(p, "immobile")) return "conditions";
    if (this.isHidden(p) && !p.hiddenMove && !n.hidden && skill.id !== "back_stab") return "conditions";
    return "ok";
  }

  /**
   * Lance une compétence après toutes les vérifications. Commun au manuel et à l'automatique.
   * Avec une incantation, l'effet part à la fin (`finishCast`) ; sinon tout de suite.
   */
  private castSkill(p: Player, skill: SkillDef, target: Player | Monster | null): SkillResult {
    if (p.respawnAt !== null) return "dead";
    const level = this.levelOf(p, skill);
    if (level === 0) return "not_unlocked";
    if (skill.target === "passive" || skill.chained) return "invalid_skill";
    if (this.incapacitated(p)) return "incapacitated";
    if (!skill.basic && this.hasAilment(p, "silence")) return "silenced";
    if (p.casting || !this.skillReady(p, skill)) return "cooldown";
    const def = skill.levels[level - 1]!;
    const needs = this.needsMet(p, skill, def);
    if (needs !== "ok") return needs;

    let resolved: Player | Monster;
    const revives = def.effects.some((e) => e.kind === "resurrect");
    if (skill.target === "self") {
      resolved = p;
    } else if (skill.target === "ally" && target?.kind === "monster" && this.healHurts(def, target)) {
      // Heal de Ragnarok : un soin lancé sur un mort-vivant le blesse.
      if (target.respawnAt !== null || target.hidden) return "invalid_target";
      resolved = target;
    } else if (skill.target === "ally") {
      // Un monstre visé par une compétence d'allié (hors soin sur un mort-vivant) : elle part sur soi.
      const ally = target?.kind === "monster" ? p : (target ?? p);
      if (ally.kind !== "player") return "invalid_target";
      if (revives ? ally.respawnAt === null : ally.respawnAt !== null) return "invalid_target";
      if (ally === p && def.effects.some((e) => e.kind === "devotion")) return "invalid_target";
      resolved = ally;
    } else {
      // Un monstre camouflé ne peut pas être frappé.
      if (!target || target.kind !== "monster" || target.respawnAt !== null || target.hidden) return "invalid_target";
      if (def.needs.targetHpBelowPct && (target.hp / target.maxHp) * 100 > def.needs.targetHpBelowPct) return "conditions";
      resolved = target;
    }
    if (resolved !== p && distance(p.pos, resolved.pos) > this.reachOf(p, skill, level)) return "out_of_range";

    this.standUp(p);
    if (resolved !== p) p.facing = Math.atan2(resolved.pos.y - p.pos.y, resolved.pos.x - p.pos.x);
    // Monstres sensibles aux sorts : alertés dès qu'une compétence (hors attaque normale) est lancée.
    if (!skill.basic) this.alertCastSensors(p);
    let castMs = Math.round((def.castMs * p.stats.derived.castPct * jobTempo(p.data.job, skill)) / 100);
    // Inspiration de Saga : la prochaine incantation seulement.
    if (castMs > 0 && this.hasFlag(p, "next_cast")) {
      p.buffs = p.buffs.filter((b) => b.flag !== "next_cast");
      this.refreshStats(p);
    }
    if (skill.basic) castMs = 0;
    if (castMs > 0) {
      p.casting = { skill, level, target: resolved, until: this.time + castMs / 1000 };
      p.selfDirty = true;
      this.events.push({
        t: "event",
        kind: "cast",
        source: p.id,
        target: resolved.id,
        skill: skill.id,
        until: Math.round(this.now() + castMs),
      });
      return "ok";
    }
    this.applySkill(p, skill, level, resolved);
    return "ok";
  }

  /** Fin d'incantation : la compétence part si la cible et les conditions tiennent encore, sinon elle est perdue sans recharge. */
  private finishCast(p: Player): void {
    const c = p.casting;
    p.casting = null;
    p.selfDirty = true;
    if (!c) return;
    const t = c.target;
    const revives = c.skill.levels[c.level - 1]!.effects.some((e) => e.kind === "resurrect");
    const valid = t.kind === "player" ? (revives ? t.respawnAt !== null : t.respawnAt === null) : t.respawnAt === null && t.hp > 0;
    if (valid && this.needsMet(p, c.skill, c.skill.levels[c.level - 1]!) === "ok") this.applySkill(p, c.skill, c.level, t);
  }

  /** Annule l'incantation en cours (déplacement). */
  private cancelCast(p: Player): void {
    if (!p.casting) return;
    p.casting = null;
    p.selfDirty = true;
  }

  /** Attaquant physique : un joueur, d'après ses stats (`left` : son arme de main gauche, 2.23). */
  private playerAttacker(p: Player, hand: "right" | "left" = "right"): PhysicalAttacker {
    const d = p.stats.derived;
    // Sur-raffinage (Ragnarok) : 0 à `overBonusMax` d'ATK d'arme en plus par niveau au-delà du sûr, à chaque coup.
    const w = weaponRefineInfo(p.data, hand);
    let over = 0;
    for (let i = 0; i < w.overLevels; i++) over += roll(this.rng, 0, w.overMax);
    const weaponAtk = hand === "left" ? (d.offhandAtk ?? 0) : d.weaponAtk;
    return {
      kind: "player",
      atk: d.atk,
      weaponAtk: weaponAtk + (weaponAtk > 0 ? over : 0),
      weaponLevel: w.level,
      ranged: p.stats.weapon === "bow",
      dex: p.stats.attributes.dex,
      hit: d.hit,
      crit: d.crit,
      maxPower: this.hasFlag(p, "max_power"),
    };
  }

  /** Défenseur : un joueur. */
  private playerDefender(p: Player): Defender {
    const d = p.stats.derived;
    return {
      kind: "player",
      def: d.def,
      defSoft: d.defSoft,
      mdef: d.mdef,
      mdefSoft: d.mdefSoft,
      flee: d.flee,
      perfectDodge: d.perfectDodge,
      attributes: p.stats.attributes,
      ...(this.incapacitated(p) ? { helpless: true } : {}),
      ...(this.hasAilment(p, "sleep") ? { asleep: true } : {}),
    };
  }

  /** Défenseur : un monstre, affaiblissement de défense compris. */
  private monsterDefender(m: Monster): Defender {
    const st = monsterStats(m.type);
    const keep = 1 - this.monsterDebuffPct(m, "defense") / 100;
    // Aveuglé : FLEE réduite d'un quart (Ragnarok).
    const blind = this.hasAilment(m, "blind") ? 0.75 : 1;
    // Empoisonné : DEF dure et douce −25 % ; gelé ou pétrifié : DEF dure ÷ 2, MDEF + 25 %.
    const poison = this.hasAilment(m, "poison") ? 0.75 : 1;
    const frozen = this.hasAilment(m, "freeze") || this.hasAilment(m, "stone");
    const helpless = this.incapacitated(m);
    return {
      kind: "monster",
      def: Math.floor(st.def * keep * poison * (frozen ? 0.5 : 1)),
      defSoft: Math.floor(st.defSoft * keep * poison),
      mdef: frozen ? Math.min(99, Math.floor((st.mdef * 125) / 100)) : st.mdef,
      ...(helpless ? { helpless: true } : {}),
      ...(this.hasAilment(m, "sleep") ? { asleep: true } : {}),
      mdefSoft: st.mdefSoft,
      // Accélération : l'AGI en plus donne autant de FLEE.
      flee: Math.floor((st.flee + (this.time < m.hasteUntil ? m.hasteAgi : 0)) * blind),
      perfectDodge: 0,
      attributes: keep < 1 ? { ...st.attributes, vit: Math.floor(st.attributes.vit * keep) } : st.attributes,
    };
  }

  /** Élément d'une frappe physique du joueur : renfort d'élément, sinon élément forgé de l'arme, sinon neutre. */
  private weaponElement(p: Player, hand: "right" | "left" = "right"): Element {
    let endow: Buff | undefined;
    for (const b of p.buffs) if (b.flag === "endow" && b.until > this.time && (!endow || b.until > endow.until)) endow = b;
    const item = hand === "left" ? offhandWeapon(p.data) : p.data.equipment.weapon;
    return endow?.element ?? item?.equip?.weapon?.element ?? "neutral";
  }

  /**
   * Modificateur d'une frappe de joueur sur ce monstre, en % (0 ou moins : aucun dégât) : élément, puis âmes
   * portées (+ % contre la race et l'élément du monstre, multipliés entre eux comme les cartes de Ragnarok), puis
   * Savoir des wyrms (+ % contre une race).
   */
  private elementPctOn(m: Monster, p: Player | undefined, element: Element): number {
    const def = this.monsterDefElement(m);
    const pct = elementModifier(element, def.element, def.level);
    if (!p || pct <= 0) return pct;
    const race = 100 + (p.souls.damageVsRace[m.type.race] ?? 0);
    const elem = 100 + (p.souls.damageVsElement[m.type.element] ?? 0);
    const skillRace = 100 + (p.passives.raceDamage[m.type.race] ?? 0);
    return Math.floor((((((pct * race) / 100) * elem) / 100) * skillRace) / 100);
  }

  /** Modificateur de taille d'une frappe physique de joueur (type d'arme contre taille du monstre), en %. */
  private sizePctOn(m: Monster, p: Player, hand: "right" | "left" = "right"): number {
    if (this.hasFlag(p, "no_size_penalty")) return 100;
    const type = hand === "left" ? (p.stats.offhand ?? "fist") : (p.stats.weapon ?? "fist");
    return SIZE_MODIFIER[type][m.type.size];
  }

  /** Garde de monstre active : bloque une part des frappes physiques (comptées comme ratées). */
  private guardBlocks(m: Monster): boolean {
    return this.time < m.guardUntil && this.rng() * 100 < m.guardBlockPct;
  }

  /** Potion la plus faible de l'inventaire que le joueur peut boire (Lancer de potion). */
  private weakestPotion(p: Player): { uid: string; def: ConsumableDef } | null {
    let best: { uid: string; def: ConsumableDef } | null = null;
    for (const item of p.data.inventory) {
      const def = ITEMS_BY_ID.get(item.def);
      if (def?.kind !== "consumable" || def.minLevel > p.data.level || def.heal <= 0) continue;
      if (!best || def.heal < best.def.heal) best = { uid: item.uid, def };
    }
    return best;
  }

  /**
   * Effet d'une compétence (après l'incantation éventuelle). `proc` : déclenchée par une autre (attaque normale,
   * enchaînement) : ni recharge ni délai, ni coût en pièces.
   */
  private applySkill(p: Player, skill: SkillDef, level: number, resolved: Player | Monster, proc = false): void {
    const def = skill.levels[level - 1]!;
    if (!proc) {
      // Attaque normale : recharge = délai d'ASPD, sans délai après lancer.
      if (skill.basic) {
        p.cooldowns.set(skill.id, this.time + (p.stats.derived.attackDelayMs * (JOB_ATTACK_TEMPO[p.data.job] ?? 1)) / 1000);
      } else {
        p.cooldowns.set(skill.id, this.time + (def.cooldownMs * jobTempo(p.data.job, skill)) / 1000);
        const delay = (def.afterCastMs * (100 - p.stats.derived.delayPct)) / 100;
        p.globalCooldownUntil = this.time + delay / 1000;
      }
    }
    // Coûts.
    const n = def.needs;
    if (n.hpCostPct) p.hp = Math.max(1, p.hp - Math.floor((p.hp * n.hpCostPct) / 100));
    if (n.currency && !proc) {
      p.data.currency -= n.currency;
    }
    let spheresUsed = 0;
    if (n.spheres === "all") spheresUsed = p.spheres;
    else if (n.spheres) spheresUsed = n.spheres;
    if (spheresUsed > 0) {
      p.spheres -= spheresUsed;
      this.refreshStats(p);
    }
    if (n.buff) {
      // La Lance de Gunnr met fin au Serment de Freyja.
      p.buffs = p.buffs.filter((b) => b.skill !== n.buff);
      this.refreshStats(p);
    }
    // Frapper ou lancer fait sortir de l'ombre, sauf ce qui s'y fait (Morsure de l'ombre).
    if (this.isHidden(p) && skill.target === "enemy" && skill.id !== "shadow_bite") p.hiddenUntil = 0;
    p.selfDirty = true;
    if (resolved !== p) p.facing = Math.atan2(resolved.pos.y - p.pos.y, resolved.pos.x - p.pos.x);
    this.events.push({ t: "event", kind: "skill", source: p.id, target: resolved.id, skill: skill.id });

    // Piège (2.22) : posé au sol sur le chemin du monstre, ses effets partent quand un monstre le déclenche.
    if (skill.trap && !proc && resolved.kind === "monster") {
      this.placeTrap(p, skill, level, resolved);
      return;
    }

    if (skill.basic && resolved.kind === "monster") {
      this.basicAttack(p, resolved);
      return;
    }

    // Destinataires : monstres touchés (compétence offensive) et joueurs touchés (soins, renforts).
    const area = def.area;
    const center = area?.center === "self" ? p.pos : resolved.pos;
    let monsters: Monster[] = [];
    let allies: Player[] = [p];
    if (skill.target === "enemy") {
      monsters = area ? this.monstersAround(p, center, area.radius, resolved as Monster) : [resolved as Monster];
    } else if (resolved.kind === "monster") {
      // Soin lancé sur un mort-vivant (voir `healHurts`).
      monsters = [resolved];
      allies = [];
    } else {
      allies = area ? this.partyAround(p, center, area.radius) : [resolved as Player];
    }
    const chargeFrom = distance(p.pos, resolved.pos);
    for (const effect of def.effects) this.applyEffect(p, skill, level, effect, monsters, allies, resolved, { chargeFrom, spheresUsed });
  }

  /** Effet d'une compétence sur ses destinataires. */
  private applyEffect(
    p: Player,
    skill: SkillDef,
    level: number,
    effect: SkillEffect,
    monsters: Monster[],
    allies: Player[],
    resolved: Player | Monster,
    ctx: { chargeFrom: number; spheresUsed: number },
  ): void {
    const alive = (m: Monster) => m.respawnAt === null && m.hp > 0;
    const ticksOf = (durationMs: number) => Math.max(1, Math.round(durationMs / EFFECT_TICK_MS));
    const heal = (factor: number) => healAmount(p.data.level, p.stats.attributes.int, factor);
    switch (effect.kind) {
      case "damage": {
        const targets = monsters.filter(alive);
        for (const m of targets) this.skillHit(p, skill, level, effect, m, targets.length, ctx);
        return;
      }
      case "dot": {
        const ticks = ticksOf(effect.durationMs);
        const d = p.stats.derived;
        const element = effect.element ?? skill.element ?? (effect.type === "physical" ? this.weaponElement(p) : "neutral");
        let total: number;
        if (effect.type === "fixed") {
          // Discordance : +3 par coup par niveau de Leçon de lyre (10 coups).
          total = (effect.flat ?? 0) + (skill.id === "dissonance" ? 30 * skillLevel(p.data, "lyre_lesson") : 0);
        } else {
          const base = effect.type === "magic" ? (d.matkMin + d.matkMax) / 2 : d.atk + d.weaponAtk * 0.9;
          total = (base * (effect.pct ?? 0)) / 100;
        }
        for (const m of monsters) {
          if (!alive(m)) continue;
          // Le lanceur l'engage comme une frappe (attribution, riposte).
          this.engage(m, p);
          m.dots = m.dots.filter((x) => !(x.skill === skill.id && x.source === p.id));
          m.dots.push({ skill: skill.id, source: p.id, type: effect.type, element, perTick: total / ticks, ticksLeft: ticks, nextTickAt: this.time + EFFECT_TICK_MS / 1000 });
        }
        return;
      }
      case "debuff":
        for (const m of monsters) {
          if (!alive(m)) continue;
          this.engage(m, p);
          if (effect.chancePct !== undefined && this.rng() * 100 >= effect.chancePct) {
            this.events.push({ t: "event", kind: "miss", target: m.id, source: p.id, skill: skill.id });
            continue;
          }
          m.debuffs = m.debuffs.filter((x) => !(x.skill === skill.id && x.stat === effect.stat));
          m.debuffs.push({ skill: skill.id, stat: effect.stat, pct: effect.pct, until: this.time + effect.durationMs / 1000 });
        }
        return;
      case "ailment":
        for (const m of monsters) if (alive(m)) this.applyAilment(m, effect.ailment, effect.chancePct, effect.durationMs, p);
        return;
      case "taunt":
        for (const m of monsters) {
          if (!alive(m)) continue;
          this.engage(m, p);
          m.aggroTarget = p.id;
        }
        return;
      case "heal": {
        const amount = effect.flat ?? heal(effect.factor ?? 0);
        for (const a of allies) this.healPlayer(a, amount, p.id, skill.id, true);
        // Mort-vivant : la moitié du soin en dégâts sacrés, selon l'élément de la cible, sans DEF ni MDEF (Ragnarok).
        for (const m of monsters) {
          if (!alive(m)) continue;
          const def = this.monsterDefElement(m);
          const pct = elementModifier("holy", def.element, def.level);
          this.damageMonster(m, p, Math.max(0, Math.floor((amount * pct) / 200)), skill.id);
        }
        return;
      }
      case "hot": {
        const ticks = ticksOf(effect.durationMs);
        const perTick = effect.flat ?? heal(effect.factor ?? 0) / ticks;
        for (const a of allies) {
          if (a.respawnAt !== null) continue;
          a.hots = a.hots.filter((h) => h.skill !== skill.id);
          a.hots.push({ skill: skill.id, source: p.id, perTick, ticksLeft: ticks, nextTickAt: this.time + EFFECT_TICK_MS / 1000, until: this.time + effect.durationMs / 1000 });
          a.selfDirty = true;
        }
        return;
      }
      case "buff":
        for (const a of allies) this.applyBuff(p, skill, effect, a);
        return;
      case "knockback":
        for (const m of monsters) if (alive(m) && !m.type.boss) this.knockback(m, p.pos, effect.tiles);
        return;
      case "summon":
        this.summon(p, effect.companion, effect.durationMs, level);
        return;
      case "homun_call": {
        const h = p.data.homun;
        if (!h || h.dead) return;
        h.summoned = !this.homuns.has(p.id);
        this.syncHomun(p);
        p.selfDirty = true;
        return;
      }
      case "homun_revive": {
        const h = p.data.homun;
        if (!h?.dead) return;
        h.dead = false;
        h.summoned = true;
        h.hp = Math.max(1, Math.floor((this.homunStatsOf(p, h).maxHp * effect.hpPct) / 100));
        this.syncHomun(p);
        p.selfDirty = true;
        return;
      }
      case "steal":
        for (const m of monsters) if (alive(m)) this.steal(p, m, effect.chancePct);
        return;
      case "mug":
        for (const m of monsters) {
          if (!alive(m) || m.mugged) continue;
          this.engage(m, p);
          if (this.rng() * 100 >= effect.chancePct) continue;
          m.mugged = true;
          const coins = 1 + Math.floor(this.rng() * m.type.level * effect.perLevel);
          p.data.currency += coins;
          p.selfDirty = true;
          this.outbox.push({ to: p.id, msg: { t: "loot", items: [], from: m.id } });
        }
        return;
      case "resurrect":
        for (const a of allies) {
          if (a.respawnAt === null) continue;
          a.respawnAt = null;
          a.hp = Math.max(1, Math.floor((this.maxHpOf(a) * effect.hpPct) / 100));
          a.selfDirty = true;
          this.events.push({ t: "event", kind: "respawn", target: a.id });
        }
        return;
      case "barrier":
        for (const a of allies) {
          if (a.respawnAt !== null) continue;
          a.barrier = { hp: Math.floor((this.maxHpOf(a) * effect.hpPct) / 100), hits: effect.hits, until: this.time + effect.durationMs / 1000 };
          a.buffs = a.buffs.filter((b) => b.skill !== skill.id);
          a.buffs.push({ skill: skill.id, amount: a.barrier.hp, until: a.barrier.until, source: p.id });
          a.selfDirty = true;
        }
        return;
      case "mark":
        for (const m of monsters) {
          if (!alive(m)) continue;
          this.engage(m, p);
          m.marked = true;
        }
        return;
      case "hide": {
        p.hiddenUntil = this.time + effect.durationMs / 1000;
        p.hiddenMove = effect.move;
        p.autoPath = null;
        // Les monstres qui le poursuivaient le perdent, sauf ceux qui voient l'invisible (insectes, démons).
        for (const m of this.monsters.values()) if (m.aggroTarget === p.id && !this.seesHidden(m)) this.loseTarget(m);
        p.selfDirty = true;
        return;
      }
      case "spheres":
        p.spheres = Math.min(effect.max, p.spheres + effect.count);
        p.spheresUntil = this.time + 600;
        this.refreshStats(p);
        return;
      case "devotion":
        for (const a of allies) {
          if (a === p || a.respawnAt !== null) continue;
          a.devotion = { by: p.id, until: this.time + effect.durationMs / 1000, range: effect.range };
          a.buffs = a.buffs.filter((b) => b.skill !== skill.id);
          a.buffs.push({ skill: skill.id, amount: 0, until: a.devotion.until, source: p.id });
          a.selfDirty = true;
        }
        return;
      case "ground":
        this.placeGround(p, skill, level, effect, resolved);
        return;
      case "turn_undead":
        for (const m of monsters) {
          if (!alive(m)) continue;
          if (this.monsterDefElement(m).element !== "undead") {
            this.events.push({ t: "event", kind: "miss", target: m.id, source: p.id, skill: skill.id });
            continue;
          }
          const a = p.stats.attributes;
          const chance = 20 * level + a.luk + a.int + p.data.level + 200 * (1 - m.hp / m.maxHp);
          if (!m.type.boss && this.rng() * 1000 < chance) this.damageMonster(m, p, m.hp, skill.id);
          else this.damageMonster(m, p, p.data.level + a.int + 10 * level, skill.id);
        }
        return;
      case "spell_break":
        for (const m of monsters) {
          if (!alive(m)) continue;
          this.engage(m, p);
          if (m.casting) {
            m.casting = null;
            this.events.push({ t: "event", kind: "cast_cancel", source: m.id, by: p.id, skill: skill.id });
          }
          if (effect.drainPct > 0) {
            const drained = this.damageMonster(m, p, Math.floor((m.maxHp * effect.drainPct) / 100), skill.id);
            if (drained > 0) this.healPlayer(p, drained, p.id, skill.id, true);
          }
        }
        return;
      case "dispel":
        for (const m of monsters) {
          if (!alive(m)) continue;
          this.engage(m, p);
          if (this.rng() * 100 >= effect.chancePct) continue;
          m.guardUntil = 0;
          m.hasteUntil = 0;
          // Les renforcements (montants négatifs) disparaissent aussi.
          m.debuffs = m.debuffs.filter((d) => d.pct >= 0);
        }
        return;
      case "cure":
        for (const a of allies) this.cureAilments(a, effect.ailments);
        return;
      case "charge":
        if (resolved.kind === "monster") this.chargeTo(p, resolved);
        return;
      case "potion": {
        const potion = this.weakestPotion(p);
        if (!potion) return;
        consumeOne(p.data, potion.uid);
        p.inventoryDirty = true;
        // Lancée, la potion soigne d'un coup, sur la base d'avant le soin étalé.
        const amount = Math.floor((potion.def.heal * POTION_TOSS_FACTOR * (effect.pct + p.passives.potionPct)) / 100);
        for (const a of allies) this.healPlayer(a, amount, p.id, skill.id, true);
        return;
      }
    }
  }

  /** Renfort sur un allié : montant (fixe, échelle d'attribut du lanceur, part d'un attribut de base de l'allié). */
  private applyBuff(p: Player, skill: SkillDef, e: BuffEffect, a: Player): void {
    if (a.respawnAt !== null) return;
    if (e.chancePct !== undefined && this.rng() * 100 >= e.chancePct) {
      this.events.push({ t: "event", kind: "miss", target: a.id, source: p.id, skill: skill.id });
      return;
    }
    let amount = a !== p && e.partyAmount !== undefined ? e.partyAmount : (e.amount ?? 0);
    if (e.scale) amount += Math.floor(p.stats.attributes[e.scale.attr] / e.scale.per);
    if (e.lesson) amount += e.lesson * skillLevel(p.data, "lyre_lesson");
    if (e.ofBase) amount = Math.floor((a.data.attributes[e.ofBase.attr] * e.ofBase.pct) / 100);
    // Un seul chant par lanceur : le nouveau remplace les autres.
    if (skill.song) a.buffs = a.buffs.filter((b) => !(b.song && b.source === p.id && b.skill !== skill.id));
    a.buffs = a.buffs.filter((b) => !(b.skill === skill.id && b.stat === e.stat && b.flag === e.flag));
    const buff: Buff = { skill: skill.id, amount, until: this.time + e.durationMs / 1000, source: p.id };
    if (e.stat) buff.stat = e.stat;
    if (e.flag) buff.flag = e.flag;
    if (e.element) buff.element = e.element;
    const weapons = a !== p && e.partyWeapons ? e.partyWeapons : e.weapons;
    if (weapons) buff.weapons = weapons;
    if (skill.song) buff.song = true;
    a.buffs.push(buff);
    if (e.flag === "poison_react") a.poisonReactLeft = amount;
    this.refreshStats(a);
  }

  /** Un coup de compétence (ou d'un déclenchement) sur un monstre. */
  private skillHit(
    p: Player,
    skill: SkillDef,
    level: number,
    e: DamageEffect,
    m: Monster,
    targets: number,
    ctx: { chargeFrom: number; spheresUsed: number },
  ): void {
    // Ne blesse que certaines races (Jugement de Forseti).
    if (e.onlyRaces && !e.onlyRaces.includes(m.type.race)) {
      this.engage(m, p);
      this.events.push({ t: "event", kind: "damage", target: m.id, source: p.id, amount: 0, skill: skill.id });
      return;
    }
    let hits = e.hitsBySize ? e.hitsBySize[m.type.size] : (e.hits ?? 1);
    // Volée de plumes : un coup par plume consommée, au plus le niveau.
    if (skill.id === "feather_volley") hits = Math.max(1, Math.min(hits, ctx.spheresUsed));
    let pct = e.pct ?? 100;
    if (e.strVsRaces?.races.includes(m.type.race)) pct += e.strVsRaces.pctPerStr * p.stats.attributes.str;
    if (e.formula === "charge") pct = 100 + 100 * Math.floor(ctx.chargeFrom / 3);
    if (e.formula === "cart_revolution") pct = 150 + cartLoad(p.data);
    if (e.formula === "cart_termination") pct = 100 + Math.floor((cartLoad(p.data) * level) / 2);
    const boost = p.passives.skillBoost.get(skill.id);
    if (boost) pct = Math.floor((pct * (100 + boost.pct)) / 100);
    const element = e.element ?? skill.element ?? (e.type === "physical" ? this.weaponElement(p) : "neutral");
    const multiplier = this.elementPctOn(m, p, element);
    const d = p.stats.derived;
    for (let i = 0; i < hits && m.respawnAt === null && m.hp > 0; i++) {
      let amount = 0;
      let crit = false;
      if (e.type === "fixed") {
        amount = this.fixedDamage(p, e, level);
        amount = Math.floor((amount * multiplier) / 100);
      } else if (e.type === "magic") {
        amount = magicAttack(d, this.monsterDefender(m), { ratioPct: pct, multiplierPct: multiplier }, this.rng);
      } else {
        if (this.guardBlocks(m)) {
          this.engage(m, p);
          this.events.push({ t: "event", kind: "miss", target: m.id, source: p.id, skill: skill.id });
          continue;
        }
        const defender = this.monsterDefender(m);
        let ratio = pct;
        if (e.byDef) {
          // Coup de Brynhild : × (DEF + VIT) / 50, sans DEF.
          ratio = Math.floor((ratio * Math.max(1, defender.def + defender.attributes.vit)) / 50);
        }
        const noDef = e.ignoreDef || e.byDef ? { ...defender, def: 0, defSoft: e.byDef ? 0 : defender.defSoft } : defender;
        const attacker = this.playerAttacker(p);
        if (e.flat && attacker.kind === "player") attacker.atk += e.flat;
        const out = physicalAttack(
          attacker,
          noDef,
          {
            ratioPct: ratio,
            basic: false,
            canMiss: true,
            hitBonus: (e.hitPct ?? 0) + (boost?.hitPct ?? 0),
            sizePct: this.sizePctOn(m, p),
            multiplierPct: multiplier,
          },
          this.rng,
        );
        if (out.result === "miss") {
          this.engage(m, p);
          this.events.push({ t: "event", kind: "miss", target: m.id, source: p.id, skill: skill.id });
          continue;
        }
        amount = out.amount;
        crit = out.crit;
        if (e.addMatk) amount += magicAttack(d, defender, { ratioPct: pct, multiplierPct: multiplier }, this.rng);
        // ATK de maîtrise contre la race (Fléau des bêtes, des draugar) : après la DEF.
        amount += p.passives.raceAtk[m.type.race] ?? 0;
      }
      if (e.split && targets > 1) amount = Math.max(1, Math.floor(amount / targets));
      this.damageMonster(m, p, amount, skill.id, crit);
    }
  }

  /** Dégâts fixes (sans défense) : `flat`, ou formule de la compétence. */
  private fixedDamage(p: Player, e: DamageEffect, level: number): number {
    const a = p.stats.attributes;
    switch (e.formula) {
      case "land_trap":
        return Math.floor(level * (a.dex + 75) * (1 + a.int / 100));
      case "claymore_trap":
        return Math.floor(level * (a.dex / 2 + 75) * (2 + a.int / 100));
      case "raven":
        return Math.floor((a.dex / 10 + a.int / 2 + p.passives.ravenAtk + 40) * 2);
      case "asura":
        return (p.stats.derived.atk + p.stats.derived.weaponAtk) * 8 + 250 + 150 * level;
      default:
        return e.flat ?? 0;
    }
  }

  /**
   * Attaque normale d'un joueur : déclenchements (triple coup, double frappe, second coup à la dague, Galdr
   * spontané, corbeau, Mains lestes), compétence copiée (Mimétisme de Loki), puis enchaînements.
   */
  private basicAttack(p: Player, m: Monster, opts: { forceCrit?: boolean } = {}): void {
    const weapon = p.data.equipment.weapon?.equip?.weapon?.type;
    const fits = (ws?: WeaponType[]) => weaponFits(ws, weapon);
    let hits = 1;
    let pct = 100;
    let element: Element | undefined;
    let chain: SkillId | undefined;
    if (p.mimic) {
      hits = p.mimic.hits;
      pct = p.mimic.ratioPct;
      element = p.mimic.element;
      p.mimic = null;
    } else if (!opts.forceCrit) {
      // Un seul remplacement : le premier déclenchement réussi (dans l'ordre des compétences apprises).
      for (const proc of p.passives.procs) {
        if (proc.hits === undefined || !fits(proc.weapons)) continue;
        if (this.rng() * 100 >= this.procChance(p, proc.chancePct)) continue;
        hits = proc.hits;
        pct = (proc.pct ?? 100 * proc.hits) / proc.hits;
        chain = proc.chain;
        break;
      }
    }
    // Deux armes (2.23, Ragnarok) : la main droite frappe à `hand.right` %, puis la main gauche à `hand.left` %.
    const dual = !!p.stats.offhand;
    const rightPct = dual ? Math.floor((pct * p.passives.hand.right) / 100) : pct;
    for (let i = 0; i < hits && m.respawnAt === null && m.hp > 0; i++) this.basicHit(p, m, rightPct, element, opts.forceCrit && i === 0);
    if (dual && m.respawnAt === null && m.hp > 0) this.basicHit(p, m, p.passives.hand.left, element, false, "left");
    // Second coup (Ambidextrie) et autres déclenchements.
    for (const proc of p.passives.procs) {
      if (m.respawnAt !== null || m.hp <= 0) break;
      if (!fits(proc.weapons) || proc.hits !== undefined) continue;
      if (this.rng() * 100 >= this.procChance(p, proc.chancePct)) continue;
      if (proc.extraPct !== undefined) this.basicHit(p, m, proc.extraPct, element, false);
      if (proc.steal) this.steal(p, m, 4 + 6 * skillLevel(p.data, "pilfer"));
      if (proc.cast) this.castProc(p, m, proc.cast, proc.maxLevel);
    }
    // Enchaînements de la Valkyrie : Göndul après un triple coup, puis Hrist (une plume).
    while (chain && m.respawnAt === null && m.hp > 0) {
      const next = SKILLS_BY_ID.get(chain);
      chain = undefined;
      const lv = next ? this.levelOf(p, next) : 0;
      if (!next || lv === 0 || this.needsMet(p, next, next.levels[lv - 1]!) !== "ok") break;
      this.applySkill(p, next, lv, m, true);
      if (next.id === "gondul_chain") chain = "hrist_finish";
    }
  }

  private procChance(p: Player, chance: number | "luk"): number {
    return chance === "luk" ? p.stats.attributes.luk * 0.3 : chance;
  }

  /** Déclenchement d'une compétence apprise (Galdr spontané : une rune de trait ; corbeau). */
  private castProc(p: Player, m: Monster, ids: SkillId[], maxLevel?: number): void {
    const learned = ids.map((id) => SKILLS_BY_ID.get(id)!).filter((s) => this.levelOf(p, s) > 0);
    if (learned.length === 0) return;
    const skill = learned[Math.floor(this.rng() * learned.length)]!;
    let level = this.levelOf(p, skill);
    if (maxLevel) level = Math.min(level, maxLevel);
    // Corbeau : niveau borné par le métier, comme Ragnarok ((métier + 9) / 10).
    if (skill.id === "huginn_strike") {
      if (!p.passives.raven) return;
      level = Math.min(level, Math.floor((jobLevel(p.data, p.data.job) + 9) / 10));
    }
    if (level > 0) this.applySkill(p, skill, level, m, true);
  }

  /** Un coup d'attaque normale (peut rater, être critique). */
  private basicHit(p: Player, m: Monster, pct: number, element: Element | undefined, forceCrit = false, hand: "right" | "left" = "right"): void {
    const multiplier = this.elementPctOn(m, p, element ?? this.weaponElement(p, hand));
    const out = this.guardBlocks(m)
      ? ({ result: "miss", perfect: false } as const)
      : physicalAttack(
          this.playerAttacker(p, hand),
          this.monsterDefender(m),
          { ratioPct: pct, basic: true, forceCrit, sizePct: this.sizePctOn(m, p, hand), multiplierPct: multiplier },
          this.rng,
        );
    if (out.result === "miss") {
      this.engage(m, p);
      this.events.push({ t: "event", kind: "miss", target: m.id, source: p.id, skill: BASIC_ATTACK });
      return;
    }
    const mastery = p.passives.raceAtk[m.type.race] ?? 0;
    this.damageMonster(m, p, out.amount + mastery, BASIC_ATTACK, out.crit);
    // Âmes d'arme : chance d'infliger un état en attaquant (contrat 2.12).
    if (m.respawnAt === null && m.hp > 0) this.soulInflict(p, m, "attack");
  }

  // -------------------------------------------------------------------------
  // Effets d'état (contrat 2.12)
  // -------------------------------------------------------------------------

  /** Cible d'un état : attributs totaux, niveau, MDEF, boss, race et élément, résistances des âmes. */
  private ailmentTarget(e: Player | Monster, ailment: StatusAilment): AilmentTarget {
    if (e.kind === "player") {
      return {
        player: true,
        level: e.data.level,
        attributes: e.stats.attributes,
        mdef: e.stats.derived.mdef,
        boss: false,
        race: null,
        element: null,
        resistPct: e.souls.resist[ailment] ?? 0,
      };
    }
    const st = monsterStats(e.type);
    return { player: false, level: e.type.level, attributes: st.attributes, mdef: st.mdef, boss: e.type.boss, race: e.type.race, element: e.type.element };
  }

  private ailmentSource(src: Player | Monster | null): { level: number; luk: number } {
    if (!src) return { level: 1, luk: 0 };
    if (src.kind === "player") return { level: src.data.level, luk: src.stats.attributes.luk };
    return { level: src.type.level, luk: monsterStats(src.type).attributes.luk };
  }

  /**
   * Tente d'infliger un état (`chancePct` = chance de base avant résistance ; `durationMs` = durée de base, défaut
   * `AILMENT_BASE_MS`). Un état déjà actif ne se recharge pas ; gel et pétrification échouent sur une cible déjà
   * hors de combat. Renvoie vrai si l'état est posé.
   */
  private applyAilment(
    target: Player | Monster,
    ailment: StatusAilment,
    chancePct: number,
    durationMs: number | null,
    source: Player | Monster | null,
  ): boolean {
    if (source?.kind === "player" && target.kind === "monster") this.engage(target, source);
    if (target.respawnAt !== null || target.hp <= 0) return false;
    if (this.hasAilment(target, ailment)) return false;
    if ((ailment === "freeze" || ailment === "stone") && this.incapacitated(target)) return false;
    const t = this.ailmentTarget(target, ailment);
    const src = this.ailmentSource(source);
    const chance = ailmentChancePct(ailment, chancePct, t, src);
    if (chance <= 0 || (chance < 100 && this.rng() * 100 >= chance)) return false;
    const ms = ailmentDurationMs(ailment, durationMs ?? AILMENT_BASE_MS[ailment], t, src);
    const tick = ailmentTickMs(ailment);
    target.ailments.set(ailment, {
      until: this.time + ms / 1000,
      source: source?.id ?? null,
      nextTickAt: this.time + (tick > 0 ? tick : 1000) / 1000,
    });
    if (INCAPACITATING.includes(ailment)) {
      if (target.kind === "monster") {
        target.casting = null;
        target.path = null;
      } else {
        this.cancelCast(target);
        target.moveToPath = null;
        target.autoPath = null;
        target.supportQueue = [];
      }
    }
    if (ailment === "silence" && target.casting) {
      if (target.kind === "monster") target.casting = null;
      else this.cancelCast(target);
    }
    if (target.kind === "player") this.refreshStats(target);
    this.events.push({ t: "event", kind: "ailment", target: target.id, ailment, on: true, ...(source ? { source: source.id } : {}) });
    return true;
  }

  private hasAilment(e: Player | Monster, ailment: StatusAilment): boolean {
    const a = e.ailments.get(ailment);
    return !!a && a.until > this.time;
  }

  /** Étourdi, gelé, pétrifié ou endormi. */
  private incapacitated(e: Player | Monster): boolean {
    return INCAPACITATING.some((a) => this.hasAilment(e, a));
  }

  /** Retire un état (soin, coup, expiration) et le signale. */
  private endAilment(e: Player | Monster, ailment: StatusAilment): void {
    if (!e.ailments.delete(ailment)) return;
    if (e.kind === "player") this.refreshStats(e);
    this.events.push({ t: "event", kind: "ailment", target: e.id, ailment, on: false });
  }

  /** Retire tous les états, sans événement (mort, réapparition, départ). */
  private clearAilments(e: Player | Monster): void {
    e.ailments.clear();
    e.confusion = { nextRollAt: 0, dir: null };
  }

  /** Soigne ces états ; renvoie vrai si au moins un a été retiré. */
  private cureAilments(e: Player | Monster, ailments: readonly StatusAilment[]): boolean {
    let cured = false;
    for (const a of ailments) {
      if (!e.ailments.has(a)) continue;
      this.endAilment(e, a);
      cured = true;
    }
    return cured;
  }

  /** Gel, pétrification, sommeil : cessent au premier dégât. */
  private breakOnDamage(e: Player | Monster): void {
    for (const a of BROKEN_BY_DAMAGE) if (e.ailments.has(a)) this.endAilment(e, a);
  }

  /**
   * Expiration des états et pertes de PV (poison, pétrification, saignement), jamais mortelles : le poison et la
   * pétrification s'arrêtent à 25 % des PV, le saignement à 1 PV. Ces pertes ne cassent ni gel ni sommeil.
   */
  private tickAilments(e: Player | Monster): void {
    for (const [ailment, a] of e.ailments) {
      if (a.until <= this.time) {
        this.endAilment(e, ailment);
        continue;
      }
      const tickMs = ailmentTickMs(ailment);
      if (tickMs === 0) continue;
      while (this.time >= a.nextTickAt && a.nextTickAt <= a.until) {
        a.nextTickAt += tickMs / 1000;
        const maxHp = e.kind === "player" ? this.maxHpOf(e) : e.maxHp;
        const floor = ailmentHpFloor(ailment, maxHp);
        const hp = Math.ceil(e.hp);
        // Saignement (2.13) : pertes fixes de Ragnarok (200 à 800 PV) prévues pour le niveau 99 ; celles d'un monstre
        // sont ramenées à son niveau (Eldkló, niveau 30 : 60 à 242).
        const src = ailment === "bleeding" && a.source ? this.monsters.get(a.source) : undefined;
        const scale = src ? Math.min(1, src.type.level / 99) : 1;
        const amount = Math.min(Math.floor(ailmentTickDamage(ailment, maxHp, e.kind === "player", this.rng) * scale), hp - floor);
        if (amount <= 0) continue;
        if (e.kind === "player") {
          e.hp -= amount;
          e.selfDirty = true;
          this.events.push({ t: "event", kind: "damage", target: e.id, source: a.source ?? e.id, amount, ailment });
        } else {
          const source = a.source ? this.players.get(a.source) : undefined;
          if (source) this.engage(e, source);
          e.hp -= amount;
          this.events.push({ t: "event", kind: "damage", target: e.id, source: a.source ?? e.id, amount, ailment });
        }
      }
    }
  }

  /**
   * Confusion : chaque seconde, une chance sur deux que les déplacements partent dans une direction au hasard
   * pendant la seconde suivante. Renvoie cette direction, ou `null` (déplacement normal).
   */
  private confusedDir(e: Player | Monster): Vec2 | null {
    if (!this.hasAilment(e, "confusion")) return null;
    if (this.time >= e.confusion.nextRollAt) {
      e.confusion.nextRollAt = this.time + 1;
      if (this.rng() < 0.5) {
        const angle = this.rng() * Math.PI * 2;
        e.confusion.dir = { x: Math.cos(angle), y: Math.sin(angle) };
      } else {
        e.confusion.dir = null;
      }
    }
    return e.confusion.dir;
  }

  /** Effets d'état sur les stats d'un joueur : poison, malédiction, cécité, gel, pétrification (Ragnarok). */
  private ailmentModifiers(p: Player): StatModifier[] {
    const has = (a: StatusAilment) => this.hasAilment(p, a);
    const out: StatModifier[] = [];
    if (has("curse")) {
      out.push({
        id: "curse",
        attributes: (attrs) => {
          attrs.luk = 0;
        },
        derived: (d) => {
          d.atk = Math.floor((d.atk * 75) / 100);
          d.moveSpeedPct = Math.min(d.moveSpeedPct, -50);
        },
      });
    }
    if (has("poison")) out.push({ id: "poison", derived: (d) => void (d.defSoft = Math.floor((d.defSoft * 75) / 100)) });
    if (has("blind")) {
      out.push({
        id: "blind",
        derived: (d) => {
          d.hit = Math.floor((d.hit * 75) / 100);
          d.flee = Math.floor((d.flee * 75) / 100);
        },
      });
    }
    if (has("freeze") || has("stone")) {
      out.push({
        id: "frozen",
        derived: (d) => {
          d.def = Math.floor(d.def / 2);
          d.mdef = Math.min(99, Math.floor((d.mdef * 125) / 100));
        },
      });
    }
    return out;
  }

  /** Élément de défense d'un joueur : neutre, sauf gel (Eau 1) et pétrification (Terre 1). */
  private playerDefElement(p: Player): { element: Element; level: 1 | 2 | 3 | 4 } {
    return ailmentDefElement([...p.ailments.keys()].filter((a) => this.hasAilment(p, a))) ?? PLAYER_DEF_ELEMENT;
  }

  /** Élément de défense d'un monstre, gel et pétrification compris. */
  private monsterDefElement(m: Monster): { element: Element; level: 1 | 2 | 3 | 4 } {
    return ailmentDefElement([...m.ailments.keys()].filter((a) => this.hasAilment(m, a))) ?? { element: m.type.element, level: m.type.elementLevel };
  }

  /**
   * Soin automatique des états (contrat 2.12) : recharge des potions prête, un état coché dans `cureAilments` :
   * boit la potion la moins chère qui le soigne. Indépendant de l'auto-combat, en combat comme hors combat
   * (un poison ou un saignement ronge encore les PV après le combat).
   */
  private autoCure(p: Player): void {
    const auto = p.data.autoCombat;
    if (this.time < p.itemCooldownUntil || this.incapacitated(p)) return;
    const wanted = auto.config.cureAilments.filter((a) => this.hasAilment(p, a));
    if (wanted.length === 0) return;
    let best: { uid: string; def: ConsumableDef } | null = null;
    for (const item of p.data.inventory) {
      const def = ITEMS_BY_ID.get(item.def);
      if (def?.kind !== "consumable" || def.minLevel > p.data.level) continue;
      if (!def.cures?.some((a) => wanted.includes(a))) continue;
      if (!best || def.value < best.def.value) best = { uid: item.uid, def };
    }
    if (best) this.drinkPotion(p, best.uid, best.def);
  }

  /** Âmes portées : chance d'infliger un état en attaquant (`attack`) ou à l'attaquant (`hit_taken`). */
  private soulInflict(p: Player, m: Monster, on: "attack" | "hit_taken"): void {
    for (const e of p.souls.inflict) {
      if (e.on !== on || m.respawnAt !== null || m.hp <= 0) continue;
      this.applyAilment(m, e.ailment, e.chancePct, null, p);
    }
  }

  /** Larcin : un objet du butin du monstre (une seule fois par monstre). */
  private steal(p: Player, m: Monster, chancePct: number): void {
    this.engage(m, p);
    if (m.stolen) return;
    const chance = chancePct + (p.stats.attributes.dex - monsterStats(m.type).attributes.dex) / 2;
    if (this.rng() * 100 >= chance) return;
    const entries = (LOOT_TABLES[m.type.id] ?? []).filter((e) => e.item && !e.slotted);
    const entry = entries[Math.floor(this.rng() * entries.length)];
    if (!entry?.item) return;
    m.stolen = true;
    const { received, lost } = addItems(p.data, [createItem(entry.item, { quantity: 1 })]);
    if (received.length > 0) p.inventoryDirty = true;
    const msg: PrivateMessage = { t: "loot", items: received, from: m.id };
    if (lost.length > 0) msg.lost = lost;
    this.outbox.push({ to: p.id, msg });
  }

  /** Repousse un monstre loin de `from`, arrêté par les obstacles. */
  private knockback(m: Monster, from: Vec2, tiles: number): void {
    const dx = m.pos.x - from.x;
    const dy = m.pos.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    m.pos = stepMovement(this.zone.info, m.pos, { x: dx / len, y: dy / len }, 1, tiles, config.monster.radius);
    m.path = null;
  }

  /** Charge : le joueur fonce jusqu'au contact du monstre. */
  private chargeTo(p: Player, m: Monster): void {
    const d = distance(p.pos, m.pos);
    if (d <= 1) return;
    const dir = { x: (m.pos.x - p.pos.x) / d, y: (m.pos.y - p.pos.y) / d };
    p.pos = stepMovement(this.zone.info, p.pos, dir, 1, d - 1);
    p.autoPath = null;
  }

  // -------------------------------------------------------------------------
  // Compagnons
  // -------------------------------------------------------------------------

  /** Invoque un compagnon (un seul de chaque type par joueur : le nouveau remplace l'ancien). */
  private summon(p: Player, type: CompanionType, durationMs: number, level: number): void {
    for (const c of this.companions.values()) if (c.owner === p.id && c.type === type) this.companions.delete(c.id);
    const id = `c${this.nextCompanionId++}`;
    this.companions.set(id, {
      id,
      kind: "companion",
      type,
      owner: p.id,
      pos: { x: p.pos.x + 0.6, y: p.pos.y + 0.6 },
      facing: p.facing,
      until: this.time + durationMs / 1000,
      nextAttackAt: this.time + 1,
      level,
    });
    if (!this.isValidPosition(this.companions.get(id)!.pos)) this.companions.get(id)!.pos = { ...p.pos };
  }

  private dismissCompanions(owner: EntityId): void {
    for (const c of [...this.companions.values()]) if (c.owner === owner) this.companions.delete(c.id);
  }

  /**
   * Plante carnivore : immobile, frappe le monstre libre le plus proche à 3 tuiles toutes les 2 s : (50 + 10 × niveau) %
   * de l'ATK du maître. Les monstres ne la visent pas. (Le golem d'argile a laissé place à l'homoncule, 2.21.)
   */
  private updateCompanion(c: Companion): void {
    const owner = this.players.get(c.owner);
    if (!owner || owner.respawnAt !== null || this.time >= c.until) {
      this.companions.delete(c.id);
      return;
    }
    const reach = 3;
    let target: Monster | undefined;
    let best = Infinity;
    for (const m of this.monsters.values()) {
      if (!this.isAlive(m) || !this.freeFor(m, owner) || (this.isBossKind(m) && owner.data.autoCombat.config.bosses === "avoid")) continue;
      const d = distance(c.pos, m.pos);
      if (d <= reach && d < best && (m.taggedBy !== null || m.aggroTarget !== null)) {
        best = d;
        target = m;
      }
    }
    if (!target || this.time < c.nextAttackAt) return;
    c.nextAttackAt = this.time + 2;
    c.facing = Math.atan2(target.pos.y - c.pos.y, target.pos.x - c.pos.x);
    const base = ((owner.stats.derived.atk + owner.stats.derived.weaponAtk) * (50 + 10 * c.level)) / 100;
    const amount = Math.max(1, Math.floor((base * (100 + owner.passives.companionPct)) / 100));
    this.damageMonster(target, owner, amount, "carnivorous_sprout");
  }

  // -------------------------------------------------------------------------
  // Homoncule de l'Alchimiste (contrat 2.21)
  // -------------------------------------------------------------------------

  /** Identifiant d'entité de l'homoncule d'un joueur. */
  static homunEntityId(owner: EntityId): EntityId {
    return `h-${owner}`;
  }

  private homunStatsOf(owner: Player, h: HomunData): HomunStats {
    return homunStats(h, owner.passives.companionPct);
  }

  /** Doit-il être dans le monde ? Alchimiste vivant, homoncule vivant et appelé, maître sans échoppe. */
  private homunPresent(p: Player): boolean {
    const h = p.data.homun;
    return !!h && !h.dead && h.summoned && p.data.job === "alchemist" && p.respawnAt === null && !p.data.vending;
  }

  /** Fait apparaître ou disparaître l'homoncule selon `homunPresent`. */
  private syncHomun(p: Player): HomunRuntime | undefined {
    const present = this.homunPresent(p);
    let h = this.homuns.get(p.id);
    if (!present) {
      if (h) this.despawnHomun(h);
      return undefined;
    }
    if (!h) {
      h = {
        id: World.homunEntityId(p.id),
        owner: p.id,
        pos: { x: p.pos.x + 0.7, y: p.pos.y + 0.7 },
        facing: p.facing,
        nextAttackAt: this.time + 1,
        cooldowns: new Map(),
        buffs: [],
        nextHungerAt: this.time + 60,
      };
      if (!this.isValidPosition(h.pos)) h.pos = { ...p.pos };
      this.homuns.set(p.id, h);
      p.selfDirty = true;
    }
    return h;
  }

  private despawnHomun(h: HomunRuntime): void {
    this.homuns.delete(h.owner);
    for (const m of this.monsters.values()) if (m.aggroTarget === h.id) this.loseTarget(m);
    const owner = this.players.get(h.owner);
    if (owner) owner.selfDirty = true;
  }

  /** État de son homoncule pour `self`. */
  private homunSelfState(p: Player): HomunState | undefined {
    const h = p.data.homun;
    if (!h) return undefined;
    return homunState(h, this.homuns.has(p.id), h.hp, p.passives.companionPct);
  }

  /** Création (ou changement d'espèce : repart du niveau 1), hors combat, avec Appel de l'homoncule. */
  homunCreate(playerId: EntityId, species: HomunSpecies): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (p.respawnAt !== null) return "dead";
    if (p.data.job !== "alchemist" || this.levelOf(p, SKILLS_BY_ID.get("mokkurkalfi_call")!) <= 0) return "not_unlocked";
    if (this.isInCombat(p)) return "in_combat";
    const old = this.homuns.get(p.id);
    if (old) this.despawnHomun(old);
    p.data.homun = newHomun(species);
    p.data.homun.hp = this.homunStatsOf(p, p.data.homun).maxHp;
    this.syncHomun(p);
    p.selfDirty = true;
    return "ok";
  }

  /** Un point de compétence d'homoncule. */
  homunLearn(playerId: EntityId, skill: string): SkillResult {
    const p = this.players.get(playerId);
    const h = p?.data.homun;
    if (!p || !h) return "not_unlocked";
    const r = canLearnHomunSkill(h, skill);
    if (r !== "ok") return r;
    h.skills[skill] = homunSkillLevel(h, skill) + 1;
    p.selfDirty = true;
    return "ok";
  }

  /** Évolution : intimité suffisante et Pierre d'éveil consommée ; PV pleins. */
  homunEvolve(playerId: EntityId): SkillResult {
    const p = this.players.get(playerId);
    const h = p?.data.homun;
    if (!p || !h || p.data.job !== "alchemist") return "not_unlocked";
    if (h.evolved || h.dead || h.intimacy < HOMUNCULUS.evolveIntimacy) return "conditions";
    if (countItem(p.data, HOMUNCULUS.evolveItem) < 1) return "not_enough_materials";
    removeItems(p.data, HOMUNCULUS.evolveItem, 1);
    h.evolved = true;
    h.hp = this.homunStatsOf(p, h).maxHp;
    p.inventoryDirty = true;
    p.selfDirty = true;
    return "ok";
  }

  /** Repas : faim et intimité ; aliment de son espèce seulement. */
  private feedHomun(p: Player, uid: string): boolean {
    const h = p.data.homun;
    const item = p.data.inventory.find((i) => i.uid === uid);
    const def = item ? ITEMS_BY_ID.get(item.def) : undefined;
    if (!h || def?.kind !== "consumable" || def.homunFood !== h.species) return false;
    consumeOne(p.data, uid);
    h.hunger = Math.min(HOMUNCULUS.hungerMax, h.hunger + HOMUNCULUS.feedAmount);
    h.intimacy = Math.min(HOMUNCULUS.intimacyMax, h.intimacy + HOMUNCULUS.intimacyPerFeed);
    p.inventoryDirty = true;
    p.selfDirty = true;
    return true;
  }

  /** XP de son maître : `HOMUNCULUS.xpSharePct` % en plus pour l'homoncule présent. */
  private shareHomunXp(p: Player, amount: number): void {
    const h = p.data.homun;
    if (!h || !this.homuns.has(p.id)) return;
    const levels = addHomunXp(h, (amount * HOMUNCULUS.xpSharePct) / 100);
    if (levels.length > 0) h.hp = this.homunStatsOf(p, h).maxHp;
    p.selfDirty = true;
  }

  /** Dégâts reçus par l'homoncule ; à 0 PV il meurt (intimité perdue, Résurrection exigée). */
  private damageHomun(owner: Player, h: HomunRuntime, amount: number, source: EntityId): void {
    const data = owner.data.homun!;
    const dealt = Math.min(amount, Math.ceil(data.hp));
    data.hp -= dealt;
    this.events.push({ t: "event", kind: "damage", target: h.id, source, amount: dealt });
    owner.selfDirty = true;
    if (data.hp > 0) return;
    data.hp = 0;
    data.dead = true;
    data.intimacy = Math.max(0, data.intimacy - HOMUNCULUS.intimacyPerDeath);
    this.events.push({ t: "event", kind: "death", target: h.id, source });
    this.despawnHomun(h);
  }

  private homunBuff(h: HomunRuntime, key: HomunRuntime["buffs"][number]["key"]): number {
    let total = 0;
    for (const b of h.buffs) if (b.key === key && b.until > this.time) total += b.amount;
    return total;
  }

  /** Défense de l'homoncule face à un monstre. */
  private homunDefender(st: HomunStats, h: HomunRuntime): Defender {
    return {
      kind: "player",
      def: st.def,
      defSoft: Math.floor(st.attributes.vit / 2),
      mdef: st.mdef,
      mdefSoft: st.mdefSoft,
      flee: st.flee + this.homunBuff(h, "flee"),
      perfectDodge: 0,
      attributes: st.attributes,
    };
  }

  /** Un monstre qui vise l'homoncule : poursuite et attaque normale (ses compétences visent les joueurs). */
  private monsterVsHomun(m: Monster, h: HomunRuntime, dt: number): void {
    const owner = this.players.get(h.owner);
    if (!owner?.data.homun || distance(m.pos, h.pos) > m.type.chaseRange) {
      this.loseTarget(m);
      return;
    }
    const d = distance(m.pos, h.pos);
    if (d > m.type.attackRange) {
      if (m.type.ai.immobile || this.hasAilment(m, "root")) return;
      if (!m.path || m.path.length === 0 || this.time >= m.nextRepathAt) {
        m.path = findPath(this.zone.info, m.pos, h.pos, config.monster.radius);
        m.nextRepathAt = this.time + config.auto.repathInterval;
      }
      if (m.path) this.followPath(m, m.path, this.monsterSpeed(m), dt, () => distance(m.pos, h.pos) <= m.type.attackRange, config.monster.radius);
      return;
    }
    m.path = null;
    m.facing = Math.atan2(h.pos.y - m.pos.y, h.pos.x - m.pos.x);
    if (this.time < m.nextAttackAt) return;
    m.nextAttackAt = this.time + m.type.attackCooldown / (1 - this.monsterDebuffPct(m, "speed") / 100);
    const st = monsterStats(m.type);
    const keep = (1 - this.monsterDebuffPct(m, "attack") / 100) * (this.hasAilment(m, "curse") ? 0.75 : 1);
    const hst = this.homunStatsOf(owner, owner.data.homun);
    const out = physicalAttack(
      { kind: "monster", atkMin: Math.floor(st.atkMin * keep), atkMax: Math.floor(st.atkMax * keep), hit: st.hit },
      this.homunDefender(hst, h),
      { ratioPct: 100, basic: true },
      this.rng,
    );
    if (out.result === "miss") {
      this.events.push({ t: "event", kind: "miss", target: h.id, source: m.id });
      return;
    }
    this.damageHomun(owner, h, out.amount, m.id);
  }

  /** Coup de l'homoncule sur un monstre : le monstre libre (ou qui le visait) se retourne contre lui. */
  private homunHit(owner: Player, h: HomunRuntime, m: Monster, amount: number, skill: string): void {
    const before = m.aggroTarget;
    this.damageMonster(m, owner, amount, skill as SkillId, false, h.id);
    if (this.isAlive(m) && (before === null || before === h.id || m.type.ai.changeTarget)) m.aggroTarget = h.id;
    // Soif de sang : vol de vie.
    const steal = this.homunBuff(h, "steal");
    const data = owner.data.homun!;
    if (steal > 0 && amount > 0) data.hp = Math.min(this.homunStatsOf(owner, data).maxHp, data.hp + Math.floor((amount * steal) / 100));
  }

  private homunReady(h: HomunRuntime, id: string): boolean {
    return this.time >= (h.cooldowns.get(id) ?? 0);
  }

  /** Renfort de l'homoncule sur son maître (et son groupe proche pour l'Élan d'Eir), venu d'une compétence d'homoncule. */
  private homunOwnerBuff(owner: Player, h: HomunRuntime, skill: string, stat: StatKey, amount: number, durationMs: number): void {
    owner.buffs = owner.buffs.filter((b) => b.skill !== `homun:${skill}`);
    owner.buffs.push({ skill: `homun:${skill}`, stat, amount, until: this.time + durationMs / 1000, source: h.id });
    this.refreshStats(owner);
  }

  /**
   * Compétences lancées seules par l'homoncule (choix de Gauthier : points à la main, sorts seuls) : soins sous
   * un seuil de PV, renforts en combat, attaques sur la cible. Renvoie vrai si une compétence part.
   */
  private homunSkills(owner: Player, h: HomunRuntime, data: HomunData, st: HomunStats, target: Monster | undefined): boolean {
    const lv = (id: string) => homunSkillLevel(data, id);
    const ready = (id: string) => lv(id) > 0 && this.homunReady(h, id);
    const use = (id: string) => {
      const def = HOMUN_SKILLS.find((s) => s.id === id)!;
      h.cooldowns.set(id, this.time + def.cooldownMs / 1000);
      this.events.push({ t: "event", kind: "skill", source: h.id, target: target?.id ?? owner.id, skill: id as SkillId });
    };
    const inCombat = this.isInCombat(owner) || !!target;
    const ownerPct = (owner.hp / this.maxHpOf(owner)) * 100;
    const healBoost = 100 + (data.species === "eir" ? HOMUN_NUMBERS.eirMindHeal(lv("eir_mind")) * (lv("eir_mind") > 0 ? 1 : 0) : 0);
    switch (data.species) {
      case "eir": {
        if (ready("eir_surge") && ownerPct < 40) {
          use("eir_surge");
          const party = this.partyAround(owner, owner.pos, 5);
          for (const a of party) this.healPlayer(a, Math.floor((this.maxHpOf(a) * HOMUN_NUMBERS.eirSurgePct(lv("eir_surge"))) / 100), h.id, null);
          return true;
        }
        if (ready("eir_hands") && ownerPct < 80) {
          use("eir_hands");
          this.healPlayer(owner, Math.floor((healAmount(data.level, st.attributes.int, HOMUN_NUMBERS.eirHandsFactor(lv("eir_hands"))) * healBoost) / 100), h.id, null);
          return true;
        }
        if (ready("eir_flight") && inCombat) {
          use("eir_flight");
          this.homunOwnerBuff(owner, h, "eir_flight", "moveSpeedPct", HOMUN_NUMBERS.eirFlightSpeed(lv("eir_flight")), 40_000);
          return true;
        }
        return false;
      }
      case "mokkur": {
        const attackers = [...this.monsters.values()].filter((m) => this.isAlive(m) && m.aggroTarget === owner.id);
        if (ready("mokkur_swap") && ownerPct < 60 && attackers.length > 0) {
          use("mokkur_swap");
          const here = { ...h.pos };
          h.pos = { ...owner.pos };
          owner.pos = here;
          for (const m of attackers) if (this.rng() * 100 < HOMUN_NUMBERS.mokkurSwapChance(lv("mokkur_swap"))) m.aggroTarget = h.id;
          return true;
        }
        if (ready("mokkur_bloodlust") && inCombat) {
          use("mokkur_bloodlust");
          const until = this.time + 60;
          h.buffs.push({ key: "atkPct", amount: HOMUN_NUMBERS.mokkurBloodAtk(lv("mokkur_bloodlust")), until }, { key: "steal", amount: HOMUN_NUMBERS.mokkurBloodSteal(lv("mokkur_bloodlust")), until });
          return true;
        }
        if (ready("mokkur_bulwark") && inCombat) {
          use("mokkur_bulwark");
          this.homunOwnerBuff(owner, h, "mokkur_bulwark", "vit", HOMUN_NUMBERS.mokkurBulwarkVit(lv("mokkur_bulwark")), 60_000);
          return true;
        }
        return false;
      }
      case "hrafn": {
        if (ready("hrafn_flit") && inCombat) {
          use("hrafn_flit");
          h.buffs.push({ key: "aspdPct", amount: HOMUN_NUMBERS.hrafnFlitAspd(lv("hrafn_flit")), until: this.time + 40 });
          return true;
        }
        if (ready("hrafn_fleet") && inCombat) {
          use("hrafn_fleet");
          h.buffs.push({ key: "flee", amount: HOMUN_NUMBERS.hrafnFleetFlee(lv("hrafn_fleet")), until: this.time + 60 });
          return true;
        }
        if (!target || distance(h.pos, target.pos) > st.range + 0.3) return false;
        const pct = ready("hrafn_dive") ? HOMUN_NUMBERS.hrafnDivePct(lv("hrafn_dive")) : ready("hrafn_moon") ? HOMUN_NUMBERS.hrafnMoonPct(lv("hrafn_moon")) : 0;
        if (pct === 0) return false;
        const id = ready("hrafn_dive") ? "hrafn_dive" : "hrafn_moon";
        use(id);
        this.homunStrike(owner, h, data, st, target, pct, id, id === "hrafn_dive");
        return true;
      }
      case "glod": {
        if (ready("glod_chaos") && (ownerPct < 80 || data.hp < st.maxHp * 0.8)) {
          use("glod_chaos");
          const amount = healAmount(data.level, st.attributes.int, HOMUN_NUMBERS.glodChaosFactor(lv("glod_chaos")));
          if (ownerPct < 80 && this.rng() < 0.5) this.healPlayer(owner, amount, h.id, null);
          else data.hp = Math.min(st.maxHp, data.hp + amount);
          return true;
        }
        if (!target || distance(h.pos, target.pos) > 6) return false;
        if (ready("glod_blaze") && data.hp > st.maxHp * 0.5) {
          use("glod_blaze");
          for (const m of [...this.monsters.values()]) {
            if (!this.isAlive(m) || distance(m.pos, h.pos) > 3 || !this.freeFor(m, owner)) continue;
            this.homunMagic(owner, h, st, m, HOMUN_NUMBERS.glodBlazePct(lv("glod_blaze")), "fire", "glod_blaze");
          }
          data.hp = 1;
          return true;
        }
        if (ready("glod_caprice")) {
          use("glod_caprice");
          const elements: Element[] = ["fire", "water", "wind", "earth"];
          const element = elements[Math.floor(this.rng() * 4)]!;
          const bolts = 1 + Math.floor(this.rng() * HOMUN_NUMBERS.glodCaprice(lv("glod_caprice")));
          this.homunMagic(owner, h, st, target, 100 * bolts, element, "glod_caprice");
          return true;
        }
        return false;
      }
    }
  }

  /** Coup physique de l'homoncule (attaque normale ou compétence), modificateur d'élément neutre du monstre. */
  private homunStrike(owner: Player, h: HomunRuntime, data: HomunData, st: HomunStats, m: Monster, ratioPct: number, skill: string, sure = false): void {
    const atkPct = 100 + this.homunBuff(h, "atkPct");
    const out = physicalAttack(
      { kind: "monster", atkMin: Math.floor((st.atk * 0.9 * atkPct) / 100), atkMax: Math.floor((st.atk * 1.1 * atkPct) / 100), hit: st.hit },
      this.monsterDefender(m),
      { ratioPct, basic: skill === "homun_attack" && !sure, canMiss: !sure, multiplierPct: this.elementPctOn(m, undefined, "neutral") },
      this.rng,
    );
    h.facing = Math.atan2(m.pos.y - h.pos.y, m.pos.x - h.pos.x);
    if (out.result === "miss") {
      this.events.push({ t: "event", kind: "miss", target: m.id, source: h.id });
      return;
    }
    void data;
    this.homunHit(owner, h, m, out.amount, skill);
  }

  private homunMagic(owner: Player, h: HomunRuntime, st: HomunStats, m: Monster, ratioPct: number, element: Element, skill: string): void {
    const amount = magicAttack({ matkMin: Math.floor(st.matk * 0.8), matkMax: st.matk }, this.monsterDefender(m), { ratioPct, multiplierPct: this.elementPctOn(m, undefined, element) }, this.rng);
    this.homunHit(owner, h, m, amount, skill);
  }

  /**
   * Un tick d'homoncule : faim (repas seul depuis le sac), résurrection automatique en auto-combat, suivi du
   * maître, compétences, attaque normale de la cible du maître (ou de ce qui les attaque).
   */
  private updateHomun(p: Player): void {
    const data = p.data.homun;
    // Résurrection automatique (choix de Gauthier : l'auto-combat la lance seul).
    if (data?.dead && p.data.autoCombat.enabled && p.data.job === "alchemist" && p.respawnAt === null && !p.casting) {
      const revive = SKILLS_BY_ID.get("mokkurkalfi_mend")!;
      const level = this.levelOf(p, revive);
      if (level > 0 && this.skillReady(p, revive) && !this.incapacitated(p)) this.castSkill(p, revive, p);
    }
    const h = this.syncHomun(p);
    if (!h || !data) return;
    // Faim : une minute de jeu = `hungerPerMinute` ; il mange seul sous le seuil ; affamé, il perd de l'intimité.
    if (this.time >= h.nextHungerAt) {
      h.nextHungerAt = this.time + 60;
      data.hunger = Math.max(0, data.hunger - HOMUNCULUS.hungerPerMinute);
      if (data.hunger <= HOMUNCULUS.feedBelow) {
        const food = p.data.inventory.find((i) => ITEMS_BY_ID.get(i.def)?.kind === "consumable" && (ITEMS_BY_ID.get(i.def) as ConsumableDef).homunFood === data.species);
        if (food) this.feedHomun(p, food.uid);
      }
      if (data.hunger <= 0) data.intimacy = Math.max(0, data.intimacy - HOMUNCULUS.intimacyStarvingPerMinute);
      p.selfDirty = true;
    }
    h.buffs = h.buffs.filter((b) => b.until > this.time);
    const st = this.homunStatsOf(p, data);
    if (data.hp > st.maxHp) data.hp = st.maxHp;
    // Régénération lente hors combat (comme le joueur, toutes les 6 s).
    if (this.tick % 120 === 0 && !this.isInCombat(p)) data.hp = Math.min(st.maxHp, data.hp + Math.max(1, Math.floor(st.maxHp / 50)));

    // Cible : celle du maître, sinon un monstre qui attaque le maître ou l'homoncule.
    const wanted = p.focus ?? p.autoTarget;
    let target = wanted ? this.monsters.get(wanted) : undefined;
    if (!this.isAlive(target)) target = [...this.monsters.values()].find((m) => this.isAlive(m) && (m.aggroTarget === p.id || m.aggroTarget === h.id));
    if (target && (this.isBossKind(target) && p.data.autoCombat.config.bosses === "avoid" && target.aggroTarget !== h.id)) target = undefined;

    // Déplacement : vers la cible, sinon près du maître.
    const goal = target ? target.pos : p.pos;
    const stopAt = target ? st.range - 0.2 : 1.2;
    const d = distance(h.pos, goal);
    if (d > stopAt) {
      const dir = { x: (goal.x - h.pos.x) / d, y: (goal.y - h.pos.y) / d };
      h.pos = stepMovement(this.zone.info, h.pos, dir, TICK_SECONDS, PLAYER_SPEED, config.monster.radius);
      h.facing = Math.atan2(dir.y, dir.x);
    }
    if (distance(h.pos, p.pos) > HOMUNCULUS.leash) h.pos = { ...p.pos };

    if (this.time < h.nextAttackAt) return;
    if (this.homunSkills(p, h, data, st, target)) {
      h.nextAttackAt = this.time + 1;
      return;
    }
    if (!target || distance(h.pos, target.pos) > st.range) return;
    h.nextAttackAt = this.time + st.attackDelayMs / 1000 / (1 + this.homunBuff(h, "aspdPct") / 100);
    this.homunStrike(p, h, data, st, target, 100, "homun_attack");
  }

  /** Le joueur engage le monstre (attribution s'il est libre, riposte). */
  private engage(m: Monster, p: Player): void {
    // Boss et serviteurs (contrat 2.13) : jamais attribués, chacun peut frapper ; l'escorte défend son boss.
    if (this.isBossKind(m)) {
      const boss = m.type.mvp ? m : m.escortOf ? this.monsters.get(m.escortOf) : undefined;
      if (boss) {
        if (boss.aggroTarget === null) boss.aggroTarget = p.id;
        for (const o of this.escortsOf(boss)) if (o.aggroTarget === null) o.aggroTarget = p.id;
      }
    } else if (m.taggedBy === null) m.taggedBy = p.id;
    // Ragnarok : un monstre qui « change de cible » suit son dernier agresseur, les autres gardent le premier.
    if (m.aggroTarget === null || m.type.ai.changeTarget || !this.players.has(m.aggroTarget)) m.aggroTarget = p.id;
    p.lastAttackAt = this.time;
    this.callAssist(m, p);
  }

  /**
   * Monstres touchés par une zone : vivants, visibles, libres pour le lanceur (non
   * attribués, ou à lui ou à son groupe), à `radius` tuiles au plus de `center`. La cible visée
   * est toujours comprise.
   */
  /** Portée d'une compétence sur un monstre ; un piège se pose jusqu'à `TRAPS.distanceFromTarget` devant lui. */
  private reachOf(p: Player, skill: SkillDef, level: number): number {
    return this.rangeOf(p, skill, level) + (skill.trap ? TRAPS.distanceFromTarget : 0);
  }

  /**
   * Pose un piège (2.22) entre le lanceur et le monstre, à `TRAPS.distanceFromTarget` tuiles de celui-ci (sur une
   * case praticable, sinon sous le monstre). Au-delà de `TRAPS.maxPerPlayer`, le plus ancien disparaît.
   */
  private placeTrap(p: Player, skill: SkillDef, level: number, m: Monster): void {
    const d = distance(p.pos, m.pos);
    const back = Math.min(TRAPS.distanceFromTarget, Math.max(0, d - 0.5));
    let pos = d > 0 ? { x: m.pos.x + ((p.pos.x - m.pos.x) / d) * back, y: m.pos.y + ((p.pos.y - m.pos.y) / d) * back } : { ...m.pos };
    if (!this.isValidPosition(pos)) pos = { ...m.pos };
    const mine = [...this.traps.values()].filter((t) => t.owner === p.id).sort((a, b) => a.until - b.until);
    while (mine.length >= TRAPS.maxPerPlayer) this.traps.delete(mine.shift()!.id);
    const id = `trap${this.nextTrapId++}`;
    this.traps.set(id, { id, owner: p.id, skill, level, pos, until: this.time + TRAPS.lifetimeMs / 1000 });
  }

  /** L'auto-combat pose un piège si le monstre arrive sur le joueur (pas encore au contact) et n'a pas déjà le sien devant lui. */
  private trapUseful(p: Player, m: Monster): boolean {
    if (m.aggroTarget !== p.id || m.type.ai.immobile) return false;
    if (distance(p.pos, m.pos) <= TRAPS.distanceFromTarget + TRAPS.triggerRadius) return false;
    for (const t of this.traps.values()) {
      if (t.owner === p.id && distance(t.pos, m.pos) <= TRAPS.distanceFromTarget + TRAPS.triggerRadius) return false;
    }
    return true;
  }

  /** Pièges (2.22) : expiration, puis déclenchement par le premier monstre libre (pour le poseur) qui passe dessus. */
  private updateTraps(): void {
    for (const t of [...this.traps.values()]) {
      const owner = this.players.get(t.owner);
      if (!owner || this.time >= t.until) {
        this.traps.delete(t.id);
        continue;
      }
      let hit: Monster | null = null;
      for (const m of this.monsters.values()) {
        if (m.respawnAt !== null || m.hp <= 0 || m.hidden || !this.freeFor(m, owner)) continue;
        if (distance(t.pos, m.pos) <= TRAPS.triggerRadius) {
          hit = m;
          break;
        }
      }
      if (!hit) continue;
      this.traps.delete(t.id);
      const def = t.skill.levels[t.level - 1]!;
      const monsters = def.area ? this.monstersAround(owner, t.pos, def.area.radius, hit) : [hit];
      this.events.push({ t: "event", kind: "skill", source: owner.id, target: hit.id, skill: t.skill.id });
      const ctx = { chargeFrom: 0, spheresUsed: 0 };
      for (const effect of def.effects) this.applyEffect(owner, t.skill, t.level, effect, monsters, [], hit, ctx);
    }
  }

  /** Le point est-il couvert par un Land Protector (2.25) ? */
  private landProtected(pos: Vec2): boolean {
    for (const g of this.grounds.values()) if (g.type === "land_protector" && distance(g.pos, pos) <= g.radius) return true;
    return false;
  }

  /**
   * Pose une zone au sol (2.25). Safety Wall sous l'allié visé ; Fire Wall en trois cases perpendiculaires à la ligne
   * lanceur → monstre, à `TRAPS.distanceFromTarget` tuiles du monstre ; Land Protector sous le lanceur, qui efface les
   * pièges et zones au sol qu'il couvre. Rien ne se pose dans un Land Protector (sauf un autre Land Protector).
   * Au plus 3 Safety Wall, 3 Fire Wall et 1 Land Protector par joueur : la plus ancienne disparaît.
   */
  private placeGround(p: Player, skill: SkillDef, level: number, e: Extract<SkillEffect, { kind: "ground" }>, resolved: Player | Monster): void {
    const until = this.time + e.durationMs / 1000;
    const cells: Vec2[] = [];
    if (e.ground === "fire_wall") {
      const d = distance(p.pos, resolved.pos);
      const back = Math.min(TRAPS.distanceFromTarget, Math.max(0, d - 0.5));
      const ux = d > 0 ? (p.pos.x - resolved.pos.x) / d : 1;
      const uy = d > 0 ? (p.pos.y - resolved.pos.y) / d : 0;
      const center = { x: resolved.pos.x + ux * back, y: resolved.pos.y + uy * back };
      for (const k of [-1, 0, 1]) cells.push({ x: center.x - uy * k, y: center.y + ux * k });
    } else {
      cells.push({ ...(e.ground === "land_protector" ? p.pos : resolved.pos) });
    }
    if (e.ground !== "land_protector" && cells.every((c) => this.landProtected(c))) {
      this.events.push({ t: "event", kind: "miss", target: resolved.id, source: p.id, skill: skill.id });
      return;
    }
    if (e.ground === "land_protector") {
      for (const t of [...this.traps.values()]) if (distance(t.pos, p.pos) <= e.radius) this.traps.delete(t.id);
      for (const g of [...this.grounds.values()]) if (g.type !== "land_protector" && distance(g.pos, p.pos) <= e.radius) this.grounds.delete(g.id);
    }
    // Limite par joueur : un Fire Wall compte pour ses trois cases.
    const per = e.ground === "land_protector" ? 1 : 3;
    const mine = [...this.grounds.values()].filter((g) => g.owner === p.id && g.type === e.ground).sort((a, b) => a.until - b.until);
    const groups = new Map<number, GroundZone[]>();
    for (const g of mine) groups.set(g.until, [...(groups.get(g.until) ?? []), g]);
    const oldest = [...groups.values()];
    while (oldest.length >= per) for (const g of oldest.shift()!) this.grounds.delete(g.id);
    for (const c of cells) {
      if (e.ground !== "land_protector" && (this.landProtected(c) || !this.isValidPosition(c))) continue;
      const id = `ground${this.nextGroundId++}`;
      this.grounds.set(id, { id, owner: p.id, type: e.ground, skill, level, pos: c, radius: e.radius, until, hitsLeft: e.hits ?? 0, pct: e.pct ?? 0, lastHit: new Map() });
    }
  }

  /** Mur de protection sous le joueur (Safety Wall, 2.25) : consomme un coup s'il y en a un. */
  private safetyWallBlocks(p: Player): GroundZone | null {
    for (const g of this.grounds.values()) {
      if (g.type !== "safety_wall" || g.hitsLeft <= 0 || distance(g.pos, p.pos) > g.radius) continue;
      g.hitsLeft--;
      if (g.hitsLeft <= 0) this.grounds.delete(g.id);
      return g;
    }
    return null;
  }

  /** Zones au sol (2.25) : expiration, cases de Fire Wall qui frappent et repoussent les monstres qui les traversent. */
  private updateGrounds(): void {
    for (const g of [...this.grounds.values()]) {
      const owner = this.players.get(g.owner);
      if (!owner || this.time >= g.until) {
        this.grounds.delete(g.id);
        continue;
      }
      if (g.type !== "fire_wall") continue;
      for (const m of this.monsters.values()) {
        if (g.hitsLeft <= 0) break;
        if (m.respawnAt !== null || m.hp <= 0 || m.hidden || !this.freeFor(m, owner)) continue;
        if (distance(g.pos, m.pos) > g.radius || this.time - (g.lastHit.get(m.id) ?? -Infinity) < FIRE_WALL_HIT_S) continue;
        g.lastHit.set(m.id, this.time);
        g.hitsLeft--;
        const ctx = { chargeFrom: 0, spheresUsed: 0 };
        this.skillHit(owner, g.skill, g.level, { kind: "damage", type: "magic", pct: g.pct, element: "fire" }, m, 1, ctx);
        // Repoussé à l'opposé du lanceur (le monstre qui arrive sur lui recule).
        if (m.respawnAt === null && m.hp > 0 && !m.type.boss) this.knockback(m, owner.pos, 1);
      }
      if (g.hitsLeft <= 0) this.grounds.delete(g.id);
    }
  }

  /** Fire Wall utile en auto (2.25) : monstre qui arrive sur le joueur, sans mur de feu à soi déjà devant lui. */
  private fireWallUseful(p: Player, m: Monster): boolean {
    if (m.aggroTarget !== p.id || m.type.ai.immobile) return false;
    if (distance(p.pos, m.pos) <= TRAPS.distanceFromTarget + 0.5) return false;
    for (const g of this.grounds.values()) if (g.owner === p.id && g.type === "fire_wall" && distance(g.pos, m.pos) <= TRAPS.distanceFromTarget + 1) return false;
    return true;
  }

  private monstersAround(p: Player, center: Vec2, radius: number, main: Monster): Monster[] {
    const out: Monster[] = [main];
    for (const m of this.monsters.values()) {
      if (m === main || m.respawnAt !== null || m.hidden || m.hp <= 0) continue;
      if (!this.freeFor(m, p) || distance(center, m.pos) > radius) continue;
      // Boss et serviteurs (contrat 2.13) : touchés par une zone seulement si la cible visée en est un.
      if (this.isBossKind(m) && !this.isBossKind(main)) continue;
      out.push(m);
    }
    return out;
  }

  /** Le lanceur et les membres vivants de son groupe à `radius` tuiles au plus de `center`. */
  private partyAround(p: Player, center: Vec2, radius: number): Player[] {
    const party = this.partyOf(p.id) ?? [p.id];
    return [...this.players.values()].filter(
      (a) => (a === p || party.includes(a.id)) && a.respawnAt === null && (a === p || distance(center, a.pos) <= radius),
    );
  }

  /** Soigne un joueur, sans dépasser ses PV max. `always` : annonce même un soin nul (soin direct). */
  private healPlayer(a: Player, amount: number, source: EntityId, skill: SkillId | null, always = false, item?: ItemDefId): void {
    if (a.respawnAt !== null) return;
    const max = this.maxHpOf(a);
    const healed = Math.max(0, Math.min(amount, Math.floor(max - a.hp)));
    if (healed === 0 && !always) return;
    a.hp = Math.min(max, a.hp + healed);
    this.events.push({ t: "event", kind: "heal", target: a.id, source, amount: healed, ...(skill ? { skill } : {}), ...(item ? { item } : {}) });
  }

  /** Affaiblissement le plus fort d'une stat du monstre, moins son renforcement le plus fort, en % (au plus 90). */
  private monsterDebuffPct(m: Monster, stat: "attack" | "defense" | "speed"): number {
    let down = 0;
    let up = 0;
    for (const d of m.debuffs) {
      if (d.stat !== stat) continue;
      if (d.pct >= 0) down = Math.max(down, d.pct);
      else up = Math.max(up, -d.pct);
    }
    return Math.min(90, down - up);
  }

  /** Soins sur la durée d'un joueur : un intervalle écoulé = un soin. */
  private tickHots(p: Player): void {
    if (p.hots.length === 0) return;
    for (const h of p.hots) {
      while (h.ticksLeft > 0 && this.time >= h.nextTickAt) {
        h.ticksLeft--;
        h.nextTickAt += EFFECT_TICK_MS / 1000;
        if (h.item) {
          // Potion : la fraction non rendue passe au soin suivant ; le dernier soin solde le total.
          const due = h.perTick + (h.carry ?? 0);
          const amount = h.ticksLeft === 0 ? Math.round(due) : Math.floor(due);
          h.carry = due - amount;
          this.healPlayer(p, amount, h.source, null, false, h.item);
        } else {
          this.healPlayer(p, Math.round(h.perTick), h.source, h.skill);
        }
      }
    }
    const before = p.hots.length;
    p.hots = p.hots.filter((h) => h.ticksLeft > 0);
    if (p.hots.length !== before) p.selfDirty = true;
  }

  /** Affaiblissements, états et dégâts sur la durée d'un monstre vivant. */
  private tickMonsterEffects(m: Monster): void {
    if (m.debuffs.length > 0) m.debuffs = m.debuffs.filter((d) => d.until > this.time);
    if (m.respawnAt === null) this.tickAilments(m);
    if (m.dots.length === 0) return;
    for (const d of m.dots) {
      while (d.ticksLeft > 0 && this.time >= d.nextTickAt && m.respawnAt === null && m.hp > 0) {
        d.ticksLeft--;
        d.nextTickAt += EFFECT_TICK_MS / 1000;
        const source = this.players.get(d.source);
        // Le lanceur est parti ou mort : l'effet s'arrête.
        if (!source || source.respawnAt !== null) {
          d.ticksLeft = 0;
          break;
        }
        const def = this.monsterDefender(m);
        const perTick = (d.perTick * this.elementPctOn(m, source, d.element)) / 100;
        const raw =
          d.type === "fixed"
            ? Math.floor(perTick)
            : d.type === "magic"
              ? Math.floor((perTick * (100 - def.mdef)) / 100) - def.mdefSoft
              : Math.floor((perTick * (100 - def.def)) / 100) - softDef(def, this.rng);
        this.damageMonster(m, source, perTick <= 0 ? 0 : Math.max(1, raw), d.skill);
      }
    }
    m.dots = m.dots.filter((d) => d.ticksLeft > 0);
  }

  /** Inflige des dégâts ; renvoie les dégâts réellement infligés. */
  private damageMonster(m: Monster, attacker: Player, amount: number, skill: SkillId, crit = false, via?: EntityId): number {
    // Attribution au premier qui frappe ; les autres peuvent frapper sans rien gagner.
    this.engage(m, attacker);
    // Marque des Nornes : ce coup fait double dégâts.
    if (m.marked && amount > 0) {
      m.marked = false;
      amount *= 2;
    }
    // Gel, pétrification, sommeil : cessent au premier coup.
    if (amount > 0) this.breakOnDamage(m);
    const dealt = Math.min(amount, m.hp);
    m.hp -= dealt;
    if (m.type.mvp && dealt > 0) {
      m.damageBy.set(attacker.id, (m.damageBy.get(attacker.id) ?? 0) + dealt);
      m.firstHitBy ??= attacker.id;
    }
    if (m.rift && this.rift) this.rift.participants.add(attacker.id);
    this.events.push({ t: "event", kind: "damage", target: m.id, source: via ?? attacker.id, amount: dealt, skill, ...(crit ? { crit: true as const } : {}) });
    if (m.hp <= 0) this.killMonster(m, attacker.id);
    return dealt;
  }

  private killMonster(m: Monster, source: EntityId): void {
    this.clearMonsterState(m);
    m.hp = 0;
    m.debuffs = [];
    m.dots = [];
    this.clearAilments(m);
    m.marked = false;
    m.stolen = false;
    m.mugged = false;
    m.respawnAt = this.time + m.type.respawnDelay + (m.type.respawnSpread > 0 ? this.rng() * m.type.respawnSpread : 0);
    m.aggroTarget = null;
    m.path = null;
    this.events.push({ t: "event", kind: "death", target: m.id, source });
    if (m.type.escort || m.type.mvp) {
      for (const p of this.players.values()) {
        if (p.focus === m.id) p.focus = null;
        if (p.autoTarget === m.id) {
          p.autoTarget = null;
          p.autoPath = null;
        }
      }
    }
    // Serviteur : ne rapporte rien et ne réapparaît pas (son boss en rappelle d'autres).
    if (m.type.escort) {
      this.monsters.delete(m.id);
      return;
    }
    if (m.type.mvp) {
      // Le boss emporte son escorte.
      for (const o of this.escortsOf(m)) {
        this.events.push({ t: "event", kind: "death", target: o.id });
        this.monsters.delete(o.id);
      }
      this.rewardBoss(m, source);
      return;
    }
    // Monstre de faille (2.24) : récompense normale, mais il ne réapparaît pas.
    if (m.rift) {
      this.monsters.delete(m.id);
      this.rift?.alive.delete(m.id);
    }

    const owner = m.taggedBy ? this.players.get(m.taggedBy) : undefined;
    m.taggedBy = null;
    for (const p of this.players.values()) {
      if (p.focus === m.id) p.focus = null;
      if (p.autoTarget === m.id) {
        p.autoTarget = null;
        p.autoPath = null;
      }
    }
    if (!owner) return;
    const sharers = this.sharers(owner, m);
    // XP : bonus de groupe puis parts égales, et le facteur de niveau de chacun.
    const n = sharers.length;
    const share = (m.type.xp * (1 + PARTY.xpBonusPerMember * (n - 1))) / n;
    const jobShare = (m.type.jobXp * (1 + PARTY.xpBonusPerMember * (n - 1))) / n;
    for (const p of sharers) {
      // Heure de bonus (2.24) : XP de base et de métier doublées pour qui l'a allumée.
      const bonus = this.bonusMultiplier(p);
      this.grantXp(p, Math.round(share * bonus * xpFactor(p.data.level, m.type.level)));
      this.grantJobXp(p, jobXpGain(jobShare * bonus * xpFactor(p.data.level, m.type.level)));
      this.advanceHunt(p, m.type.id);
      // Quêtes journalières : celles du jour (données au besoin si minuit est passé).
      if (ensureQuests(p.data, this.now())) p.selfDirty = true;
      if (advanceQuests(p.data, m.type.id)) p.selfDirty = true;
    }
    // Butin : chaque objet va à un membre proche tiré au sort.
    const byRecipient = new Map<Player, ItemInstance[]>();
    // Heure de bonus (2.24) : chances des composants et des âmes multipliées selon la part du groupe qui l'a allumée.
    const lootBonus = sharers.reduce((sum, p) => sum + this.bonusMultiplier(p), 0) / n;
    const loot = this.rollLoot(m.type.id, false, lootBonus);
    loot.push(...this.bonusLoot(m.type.id, sharers));
    for (const item of loot) {
      const p = n === 1 ? owner : sharers[Math.floor(this.rng() * n)]!;
      const list = byRecipient.get(p) ?? [];
      list.push(item);
      byRecipient.set(p, list);
    }
    for (const [p, items] of byRecipient) {
      const { received, lost } = addItems(p.data, items);
      if (received.length > 0) p.inventoryDirty = true;
      if (received.length > 0 || lost.length > 0) {
        const msg: PrivateMessage = { t: "loot", items: received, from: m.id };
        if (lost.length > 0) msg.lost = lost;
        this.outbox.push({ to: p.id, msg });
      }
    }
  }

  /**
   * Récompense d'un boss (contrat 2.13), collaborative :
   * - dégâts additionnés par groupe (un joueur sans groupe forme le sien) ;
   * - XP de base et de métier partagée entre les groupes au prorata de leurs dégâts, puis dans chaque groupe selon
   *   les règles de groupe (bonus par membre, parts égales, facteur de niveau) ;
   * - butin au groupe vainqueur (le plus de dégâts), objet par objet au hasard entre ses membres ;
   * - MVP : le meilleur dégât de ce groupe reçoit l'XP MVP et la table MVP (`mvp_reward`) ;
   * - la victoire compte (paliers de chasse, quêtes) pour tous ceux qui partagent l'XP.
   * Seuls comptent les joueurs présents dans la zone ; un membre qui n'a pas frappé doit être vivant et proche.
   */
  private rewardBoss(m: Monster, lastHit: EntityId): void {
    this.rewardBossBonus(m, lastHit);
    const groups = new Map<string, { members: Player[]; damage: number }>();
    for (const [id, dmg] of m.damageBy) {
      const party = this.partyOf(id);
      const key = party ? [...party].sort().join(",") : id;
      const g = groups.get(key) ?? { members: [], damage: 0 };
      g.damage += dmg;
      groups.set(key, g);
    }
    // Membres de chaque groupe présents dans la zone : ceux qui ont frappé, et les autres vivants et proches.
    for (const [key, g] of groups) {
      for (const id of key.split(",")) {
        const p = this.players.get(id);
        if (!p) continue;
        const hit = (m.damageBy.get(id) ?? 0) > 0;
        if (hit || (p.respawnAt === null && p.hp > 0 && distance(p.pos, m.pos) <= PARTY.shareRange)) g.members.push(p);
      }
    }
    const total = [...groups.values()].reduce((sum, g) => sum + g.damage, 0);
    let winner: { members: Player[]; damage: number } | null = null;
    for (const g of groups.values()) {
      if (g.members.length === 0 || total <= 0) continue;
      if (!winner || g.damage > winner.damage) winner = g;
      const n = g.members.length;
      const part = g.damage / total;
      const share = (m.type.xp * part * (1 + PARTY.xpBonusPerMember * (n - 1))) / n;
      const jobShare = (m.type.jobXp * part * (1 + PARTY.xpBonusPerMember * (n - 1))) / n;
      for (const p of g.members) {
        const bonus = this.bonusMultiplier(p);
        this.grantXp(p, Math.round(share * bonus * xpFactor(p.data.level, m.type.level)));
        this.grantJobXp(p, jobXpGain(jobShare * bonus * xpFactor(p.data.level, m.type.level)));
        this.advanceHunt(p, m.type.id);
        if (ensureQuests(p.data, this.now())) p.selfDirty = true;
        if (advanceQuests(p.data, m.type.id)) p.selfDirty = true;
      }
    }
    const mvp = winner ? [...winner.members].sort((a, b) => (m.damageBy.get(b.id) ?? 0) - (m.damageBy.get(a.id) ?? 0))[0]! : null;
    m.tomb = {
      pos: { x: round3(m.pos.x), y: round3(m.pos.y) },
      diedAt: this.now(),
      party: winner ? winner.members.map((p) => p.name) : [],
      mvp: mvp?.name ?? "",
    };
    m.damageBy.clear();
    if (winner && mvp) {
      // Butin : chaque objet à un membre du groupe vainqueur tiré au sort.
      const byRecipient = new Map<Player, ItemInstance[]>();
      for (const item of this.rollLoot(m.type.id)) {
        const p = winner.members[Math.floor(this.rng() * winner.members.length)]!;
        byRecipient.set(p, [...(byRecipient.get(p) ?? []), item]);
      }
      for (const [p, items] of byRecipient) this.deliverLoot(p, items, m.id);
      // MVP : XP MVP (facteur de niveau compris) et table MVP.
      const xp = Math.round(m.type.mvpXp * xpFactor(mvp.data.level, m.type.level));
      this.grantXp(mvp, xp);
      const { received, lost } = addItems(mvp.data, this.rollLoot(m.type.id, true));
      if (received.length > 0) mvp.inventoryDirty = true;
      const reward: PrivateMessage = { t: "mvp_reward", monsterType: m.type.id, xp, items: received };
      if (lost.length > 0) reward.lost = lost;
      this.outbox.push({ to: mvp.id, msg: reward });
      this.zoneMessages.push({ t: "mvp", monsterType: m.type.id, party: m.tomb.party, mvp: m.tomb.mvp });
    }
    this.zoneMessages.push({ t: "boss_status", status: this.bossStatus(m) });
  }

  /** Remet des objets à un joueur et l'en informe (`loot`, `lost` si l'inventaire est plein). */
  private deliverLoot(p: Player, items: ItemInstance[], from: EntityId): void {
    const { received, lost } = addItems(p.data, items);
    if (received.length > 0) p.inventoryDirty = true;
    if (received.length > 0 || lost.length > 0) {
      const msg: PrivateMessage = { t: "loot", items: received, from };
      if (lost.length > 0) msg.lost = lost;
      this.outbox.push({ to: p.id, msg });
    }
  }

  /**
   * Joueurs qui se partagent un monstre tué : celui qui l'a attribué, puis les membres de son
   * groupe présents dans la zone, vivants et à `PARTY.shareRange` tuiles au plus du monstre.
   */
  sharers(owner: Player, m: Monster): Player[] {
    const out = [owner];
    for (const id of this.partyOf(owner.id) ?? []) {
      if (id === owner.id) continue;
      const p = this.players.get(id);
      if (!p || p.respawnAt !== null || p.hp <= 0) continue;
      if (distance(p.pos, m.pos) > PARTY.shareRange) continue;
      out.push(p);
    }
    return out;
  }

  /** Vrai si le monstre est libre pour ce joueur : sans attribution, ou attribué à lui ou à son groupe. */
  freeFor(m: Monster, p: Player): boolean {
    if (m.taggedBy === null || m.taggedBy === p.id) return true;
    return this.partyOf(p.id)?.includes(m.taggedBy) ?? false;
  }

  /**
   * Paliers de chasse : une victoire de plus sur ce type ; chaque palier atteint donne sa
   * récompense (annoncée par `hunt_reward`). Au dernier palier, un cycle plus long commence.
   */
  advanceHunt(p: Player, type: MonsterTypeId): void {
    const def = HUNTS.get(type);
    if (!def) return;
    const progress = (p.data.hunts[type] ??= { kills: 0, cycles: 0 });
    progress.kills++;
    p.selfDirty = true;
    const thresholds = tierKills(def, progress.cycles);
    def.tiers.forEach((tier, i) => {
      if (thresholds[i] !== progress.kills) return;
      const msg: PrivateMessage = { t: "hunt_reward", monsterType: type, kills: progress.kills, items: [] };
      const r = tier.reward;
      if (r.kind === "currency") {
        p.data.currency += r.amount;
        msg.currency = r.amount;
      } else if (r.kind === "huntCurrency") {
        p.data.huntCurrency += r.amount;
        msg.huntCurrency = r.amount;
      } else {
        const { received, lost } = addItems(p.data, [createItem(r.item, { quantity: r.quantity })]);
        msg.items = received;
        if (received.length > 0) p.inventoryDirty = true;
        if (lost.length > 0) msg.lost = lost;
      }
      this.outbox.push({ to: p.id, msg });
    });
    if (progress.kills >= thresholds[thresholds.length - 1]!) {
      progress.kills = 0;
      progress.cycles++;
    }
  }

  /** XP au joueur ; chaque niveau gagné rend tous les PV et est annoncé à la zone. */
  grantXp(p: Player, amount: number): void {
    this.shareHomunXp(p, amount);
    const levels = addXp(p.data, amount);
    p.selfDirty = true;
    if (levels.length === 0) return;
    this.refreshStats(p);
    p.hp = this.maxHpOf(p);
    for (const level of levels) this.events.push({ t: "event", kind: "level_up", target: p.id, level });
  }

  /** XP de métier de la classe active ; chaque niveau de métier gagné est annoncé à la zone. */
  grantJobXp(p: Player, amount: number): void {
    if (amount <= 0) return;
    const levels = addJobXp(p.data, amount);
    p.selfDirty = true;
    if (levels.length === 0) return;
    this.refreshStats(p);
    for (const level of levels) this.events.push({ t: "event", kind: "job_level_up", target: p.id, job: p.data.job, level });
  }

  /**
   * Flair du nain (forgeron) et Cueillette (alchimiste) : chance de tirer une seconde fois le butin, gardé pour
   * les seuls composants visés. Le meilleur porteur parmi ceux qui partagent la victoire compte pour le groupe.
   */
  bonusLoot(type: MonsterTypeId, sharers: Player[]): ItemInstance[] {
    let weapon = 0;
    let potion = 0;
    let prepare = 0;
    for (const p of sharers) {
      weapon = Math.max(weapon, p.passives.loot.weapon);
      const prep = skillLevel(p.data, "prepare_potion");
      if (p.passives.loot.potion > potion || (p.passives.loot.potion === potion && potion > 0 && prep > prepare)) {
        potion = p.passives.loot.potion;
        prepare = prep;
      }
    }
    const out: ItemInstance[] = [];
    if (weapon > 0 && this.rng() * 100 < weapon) {
      out.push(...this.rollLoot(type).filter((i) => WEAPON_FORGE_MATERIALS.has(i.def)));
    }
    if (potion > 0 && prepare > 0 && this.rng() * 100 < potion) {
      const wanted = potionMaterials(prepare);
      out.push(...this.rollLoot(type).filter((i) => wanted.has(i.def)));
    }
    return out;
  }

  /**
   * Récompenses de boss en plus du MVP (2.24, `BOSS_BONUS`) : participation (au moins `participationPct` % des PV
   * infligés), premier coup (une fois par jour et par joueur) et dernier coup. Joueurs présents dans la zone seulement.
   */
  private rewardBossBonus(m: Monster, lastHit: EntityId): void {
    const mvpXp = (p: Player, pct: number) => Math.round((m.type.mvpXp * xpFactor(p.data.level, m.type.level) * pct) / 100);
    const send = (p: Player, kind: "participation" | "first_hit" | "last_hit", xp: number, items: ItemInstance[]) => {
      if (xp > 0) this.grantXp(p, xp);
      const { received, lost } = addItems(p.data, items);
      if (received.length > 0) p.inventoryDirty = true;
      const msg: PrivateMessage = { t: "boss_bonus", monsterType: m.type.id, kind, xp, items: received };
      if (lost.length > 0) msg.lost = lost;
      this.outbox.push({ to: p.id, msg });
    };
    const threshold = (m.maxHp * BOSS_BONUS.participationPct) / 100;
    for (const [id, dmg] of m.damageBy) {
      const p = this.players.get(id);
      if (p && dmg >= threshold) send(p, "participation", 0, this.zoneComponents(BOSS_BONUS.participationComponents));
    }
    const first = m.firstHitBy ? this.players.get(m.firstHitBy) : undefined;
    if (first) {
      ensureDaily(first.data, this.now());
      if (!first.data.daily.firstHits.includes(m.type.id)) {
        first.data.daily.firstHits.push(m.type.id);
        send(first, "first_hit", mvpXp(first, BOSS_BONUS.firstHitXpPct), []);
      }
    }
    const last = this.players.get(lastHit);
    if (last) send(last, "last_hit", mvpXp(last, BOSS_BONUS.lastHitXpPct), []);
  }

  /** Composants de forge de la zone (2.24) : `count` unités tirées au hasard parmi ceux que lâchent ses monstres. */
  zoneComponents(count: number): ItemInstance[] {
    const pool = new Set<ItemDefId>();
    for (const spawn of this.zone.monsterSpawns) {
      for (const entry of LOOT_TABLES[spawn.type] ?? []) {
        if (entry.item && ITEMS_BY_ID.get(entry.item)?.kind === "material") pool.add(entry.item);
      }
    }
    const list = [...pool];
    const out: ItemInstance[] = [];
    for (let i = 0; i < count && list.length > 0; i++) out.push(createItem(list[Math.floor(this.rng() * list.length)]!, { quantity: 1 }));
    return out;
  }

  // -------------------------------------------------------------------------
  // Failles (contrat 2.24)
  // -------------------------------------------------------------------------

  /** Faille ouverte, telle qu'annoncée (`rift`), ou null. */
  riftState(): RiftState | null {
    if (!this.rift) return null;
    return {
      zone: this.zone.info.id,
      pos: { x: round3(this.rift.pos.x), y: round3(this.rift.pos.y) },
      wave: this.rift.wave,
      remaining: this.rift.alive.size,
      until: this.rift.until,
    };
  }

  /** Zone de chasse (des monstres y apparaissent) : une faille peut s'y ouvrir. */
  canOpenRift(): boolean {
    return this.zone.monsterSpawns.length > 0 && !this.rift;
  }

  /** Ouvre une faille en un point au hasard de la zone (2.24), première vague comprise. */
  openRift(): boolean {
    if (!this.canOpenRift()) return false;
    this.rift = { pos: this.randomBossSpot(), wave: 0, until: this.now() + RIFT.durationMs, alive: new Set(), participants: new Set() };
    this.spawnRiftWave();
    this.log(`faille ouverte (${this.zone.info.id}) en ${this.rift.pos.x.toFixed(1)}, ${this.rift.pos.y.toFixed(1)}`);
    this.announcements.push({ t: "rift", status: "open", rift: this.riftState()! });
    return true;
  }

  /** Vague suivante : `RIFT.perWave` monstres des types de la zone, autour de la faille. */
  private spawnRiftWave(): void {
    const rift = this.rift!;
    rift.wave++;
    const types = [...new Set(this.zone.monsterSpawns.map((s) => s.type))].filter((t) => !MONSTER_TYPES_BY_ID.get(t)?.mvp);
    for (let i = 0; i < RIFT.perWave && types.length > 0; i++) {
      const type = types[Math.floor(this.rng() * types.length)]!;
      const m = this.addMonster(type, this.riftSpot(rift.pos));
      m.rift = true;
      rift.alive.add(m.id);
    }
  }

  /** Point libre à `RIFT.radius` tuiles au plus de la faille (à défaut, la faille elle-même). */
  private riftSpot(center: Vec2): Vec2 {
    for (let i = 0; i < 50; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = this.rng() * RIFT.radius;
      const pos = { x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r };
      if (this.isValidPosition(pos) && findPath(this.zone.info, center, pos)) return pos;
    }
    return { ...center };
  }

  /** Vagues, fermeture (toutes vaincues) et temps écoulé. */
  private updateRift(): void {
    const rift = this.rift;
    if (!rift) return;
    if (rift.alive.size === 0) {
      if (rift.wave < RIFT.waves) {
        this.spawnRiftWave();
        this.announcements.push({ t: "rift", status: "wave", rift: this.riftState()! });
        return;
      }
      const state = this.riftState()!;
      this.rift = null;
      this.rewardRift(rift);
      this.log(`faille fermée (${this.zone.info.id}), ${rift.participants.size} participant(s)`);
      this.announcements.push({ t: "rift", status: "closed", rift: state });
      return;
    }
    if (this.now() < rift.until) return;
    for (const id of rift.alive) {
      const m = this.monsters.get(id);
      if (!m) continue;
      this.clearMonsterState(m);
      this.monsters.delete(id);
      this.events.push({ t: "event", kind: "death", target: id });
      for (const p of this.players.values()) {
        if (p.focus === id) p.focus = null;
        if (p.autoTarget === id) {
          p.autoTarget = null;
          p.autoPath = null;
        }
      }
    }
    rift.alive.clear();
    const state = this.riftState() ?? { zone: this.zone.info.id, pos: rift.pos, wave: rift.wave, remaining: 0, until: rift.until };
    this.rift = null;
    this.log(`faille expirée (${this.zone.info.id})`);
    this.announcements.push({ t: "rift", status: "expired", rift: { ...state, remaining: 0 } });
  }

  /** Faille fermée à temps : composants de la zone et XP de `RIFT.rewardKillsXp` victoires à chaque participant présent. */
  private rewardRift(rift: Rift): void {
    const types = [...new Set(this.zone.monsterSpawns.map((s) => s.type))]
      .map((t) => MONSTER_TYPES_BY_ID.get(t))
      .filter((t): t is MonsterType => !!t && !t.mvp);
    if (types.length === 0) return;
    const avgXp = types.reduce((sum, t) => sum + t.xp, 0) / types.length;
    const avgLevel = types.reduce((sum, t) => sum + t.level, 0) / types.length;
    for (const id of rift.participants) {
      const p = this.players.get(id);
      if (!p) continue;
      const xp = Math.round(avgXp * RIFT.rewardKillsXp * xpFactor(p.data.level, Math.round(avgLevel)));
      this.grantXp(p, xp);
      const { received, lost } = addItems(p.data, this.zoneComponents(RIFT.rewardComponents));
      if (received.length > 0) p.inventoryDirty = true;
      const msg: PrivateMessage = { t: "rift_reward", xp, items: received };
      if (lost.length > 0) msg.lost = lost;
      this.outbox.push({ to: p.id, msg });
    }
  }

  /**
   * Tire le butin d'un type de monstre (`mvp` : la table MVP d'un boss). `bonus` (heure de bonus, 2.24) multiplie
   * les chances des composants et des âmes (pas de l'équipement), plafonnées à 100 % : un échec peut devenir un
   * succès sur `lootRng`, sans décaler le flux du combat.
   *
   * Une entrée réglée le 19/12/2026 (`roChance`) consomme sur le flux du combat les mêmes tirages qu'avec sa chance de
   * Ragnarok (tirage, puis quantité ou objet si ce tirage passait) : à taux baissé, le même tirage décide avec la chance
   * réglée ; à taux relevé, un échec devient un succès sur `lootRng`. Changer ces taux ne décale donc pas le combat des
   * simulations d'équilibrage à graine fixe.
   */
  rollLoot(type: MonsterTypeId, mvp = false, bonus = 1): ItemInstance[] {
    const out: ItemInstance[] = [];
    for (const entry of (mvp ? MVP_LOOT_TABLES : LOOT_TABLES)[type] ?? []) {
      let rng = entry.weaponDrop ? this.weaponDropRng : this.rng;
      const base = entry.roChance ?? entry.chance;
      const roll = rng();
      const mainHit = roll < base;
      let hit = mainHit;
      if (entry.roChance !== undefined) {
        if (entry.chance <= base) hit = roll < entry.chance;
        else if (!mainHit) {
          hit = this.lootRng() < (entry.chance - base) / (1 - base);
          // Succès ajouté : ses tirages (quantité, objet) passent par le flux à part.
          rng = this.lootRng;
        }
      }
      if (!hit && bonus > 1 && !entry.slotted && entry.chance < 1) {
        const kind = entry.item ? ITEMS_BY_ID.get(entry.item)?.kind : undefined;
        if ((kind === "material" || kind === "soul") && this.lootRng() < (Math.min(1, entry.chance * bonus) - entry.chance) / (1 - entry.chance)) {
          hit = true;
          if (!mainHit) rng = this.lootRng;
        }
      }
      if (!mainHit && !hit) continue;
      if (entry.slottedFromZone !== undefined) {
        const max = entry.slottedMaxLevel;
        const pool = slottedEquipmentOfZone(entry.slottedFromZone).filter((d) => max === undefined || d.minLevel <= max);
        const def = pool[Math.floor(rng() * pool.length)];
        if (def && hit) out.push(createItem(def.id, { slotted: true }));
        continue;
      }
      if (!entry.item) continue;
      const min = entry.min ?? 1;
      const max = entry.max ?? min;
      const quantity = min + Math.floor(rng() * (max - min + 1));
      if (hit) out.push(createItem(entry.item, { quantity, slotted: entry.slotted ?? false }));
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Combat automatique
  // -------------------------------------------------------------------------

  /** Monstre autorisé par la configuration (filtre de types). */
  private allowedByConfig(p: Player, m: Monster): boolean {
    if (p.data.quests.auto && p.questHunt) return m.type.id === p.questHunt;
    const targets = p.data.autoCombat.config.targets;
    return targets === "all" || targets.includes(m.type.id);
  }

  /** Vivant et attaquable (pas camouflé). */
  private isAlive(m: Monster | undefined): m is Monster {
    return !!m && m.respawnAt === null && !m.hidden;
  }

  /** Monstre dans la zone de chasse (rayon autour du point d'allumage, ou à portée sur place). Les quêtes chassent partout. */
  private inHuntArea(p: Player, m: Monster): boolean {
    if (p.data.quests.auto) return true;
    const hunt = p.data.autoCombat.config.hunt;
    if (hunt.mode === "radius") return distance(p.huntCenter, m.pos) <= hunt.tiles;
    if (hunt.mode === "in_place") return distance(p.pos, m.pos) <= this.autoReach(p, this.autoSkillOrder(p));
    return true;
  }

  /**
   * Choix de la cible : le focus d'abord ; sinon la cible en cours si elle reste valable ;
   * sinon un monstre qui attaque le joueur ; sinon le monstre autorisé le plus proche de la zone de chasse
   * qui n'est pas attribué à un autre joueur et n'est pas jugé inaccessible.
   */
  chooseTarget(p: Player): Monster | null {
    const focus = p.focus ? this.monsters.get(p.focus) : undefined;
    if (this.isAlive(focus)) return focus;

    // Faille ouverte (2.24) : ses monstres d'abord, où qu'ils soient, sauf légitime défense.
    if (this.rift && !p.data.quests.auto && p.data.autoCombat.config.joinRifts !== false) {
      const attacker = this.nearestAttacker(p);
      if (attacker) return attacker;
      let best: Monster | null = null;
      for (const id of this.rift.alive) {
        const m = this.monsters.get(id);
        if (!this.isAlive(m) || (p.unreachable.get(m.id) ?? 0) > this.time) continue;
        if (!best || distance(p.pos, m.pos) < distance(p.pos, best.pos)) best = m;
      }
      if (best) return best;
    }

    const reachableBoss = (m: Monster) => (p.unreachable.get(m.id) ?? 0) <= this.time;
    // Boss (contrat 2.13) : `focus` = un boss vivant à portée passe avant tout ; sinon boss et serviteurs sont évités.
    if (!p.data.quests.auto && p.data.autoCombat.config.bosses === "focus") {
      let boss: Monster | null = null;
      for (const m of this.monsters.values()) {
        if (!m.type.mvp || !this.isAlive(m) || !reachableBoss(m) || !this.inHuntArea(p, m)) continue;
        if (distance(p.pos, m.pos) > BOSS_FOCUS_RANGE) continue;
        if (!boss || distance(p.pos, m.pos) < distance(p.pos, boss.pos)) boss = m;
      }
      if (boss) {
        // Légitime défense : un monstre ordinaire qui l'attaque passe avant le boss, puis il y revient.
        let attacker: Monster | null = null;
        for (const m of this.monsters.values()) {
          if (!this.isAlive(m) || m.aggroTarget !== p.id || this.isBossKind(m) || !reachableBoss(m)) continue;
          if (!attacker || distance(p.pos, m.pos) < distance(p.pos, attacker.pos)) attacker = m;
        }
        return attacker ?? boss;
      }
    }

    const free = (m: Monster) => this.freeFor(m, p) && !this.isBossKind(m);
    const reachable = (m: Monster) => (p.unreachable.get(m.id) ?? 0) <= this.time;

    const current = p.autoTarget ? this.monsters.get(p.autoTarget) : undefined;
    if (
      this.isAlive(current) &&
      free(current) &&
      reachable(current) &&
      (current.aggroTarget === p.id || (this.allowedByConfig(p, current) && this.inHuntArea(p, current)))
    ) {
      return current;
    }

    let best: Monster | null = null;
    let bestDist = Infinity;
    for (const m of this.monsters.values()) {
      if (!this.isAlive(m) || m.aggroTarget !== p.id || this.isBossKind(m) || !reachable(m)) continue;
      const d = distance(p.pos, m.pos);
      if (d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    if (best) return best;

    const candidates = [...this.monsters.values()]
      .filter((m) => this.isAlive(m) && free(m) && reachable(m) && this.allowedByConfig(p, m) && this.inHuntArea(p, m))
      .map((m) => ({ m, d: distance(p.pos, m.pos) }))
      .sort((a, b) => a.d - b.d);
    // Vérifie l'accès au plus proche ; un monstre inaccessible est écarté quelques secondes.
    for (const { m } of candidates.slice(0, 3)) {
      if (findPath(this.zone.info, p.pos, m.pos)) return m;
      p.unreachable.set(m.id, this.time + config.auto.unreachableCooldown);
    }
    return null;
  }

  /**
   * Combat vain : la cible de l'auto-combat l'attaque depuis `futileWindow` s et a perdu moins de `futileMinPct` % de
   * ses PV max par minute. Elle est alors écartée `futileCooldown` s (comme un monstre inaccessible) et l'auto cherche
   * une autre cible. Le focus du joueur n'est jamais lâché.
   */
  private futileFight(p: Player, target: Monster): boolean {
    if (p.focus !== null || target.aggroTarget !== p.id) {
      p.autoEngage = null;
      return false;
    }
    if (p.autoEngage?.target !== target.id) {
      p.autoEngage = { target: target.id, since: this.time, hp: target.hp };
      return false;
    }
    const elapsed = this.time - p.autoEngage.since;
    if (elapsed < config.auto.futileWindow) return false;
    const lostPctPerMin = ((p.autoEngage.hp - target.hp) / target.maxHp) * 100 * (60 / elapsed);
    if (lostPctPerMin >= config.auto.futileMinPct) {
      p.autoEngage = { target: target.id, since: this.time, hp: target.hp };
      return false;
    }
    p.autoEngage = null;
    p.unreachable.set(target.id, this.time + config.auto.futileCooldown);
    return true;
  }

  /** Allié (soi compris : soi et son groupe) le plus blessé à portée, sous le seuil de soin automatique. */
  private woundedAlly(p: Player, range: number, skip: (a: Player) => boolean = () => false): Player | null {
    let best: Player | null = null;
    let bestRatio: number = config.auto.healBelow;
    const party = this.partyOf(p.id) ?? [p.id];
    for (const ally of this.players.values()) {
      if (ally.respawnAt !== null || skip(ally) || (ally !== p && !party.includes(ally.id))) continue;
      if (ally !== p && distance(p.pos, ally.pos) > range) continue;
      const ratio = ally.hp / this.maxHpOf(ally);
      if (ratio < bestRatio) {
        best = ally;
        bestRatio = ratio;
      }
    }
    return best;
  }

  /** Portée d'approche de l'auto-combat : la plus courte des compétences offensives de l'ordre utilisables, sinon l'attaque normale. */
  private autoReach(p: Player, order: SkillDef[]): number {
    const ranges: number[] = [];
    for (const s of order) {
      // Les pièges se posent devant le monstre : ils ne rapprochent pas le joueur.
      if (s.basic || s.target !== "enemy" || s.trap) continue;
      const lv = this.levelOf(p, s);
      const def = s.levels[lv - 1]!;
      if (def.needs.weapons || def.needs.shield) {
        if (this.needsMet(p, s, def) === "wrong_weapon") continue;
      }
      ranges.push(this.rangeOf(p, s, lv));
    }
    return ranges.length > 0 ? Math.min(...ranges) : this.rangeOf(p, SKILLS_BY_ID.get(BASIC_ATTACK)!, 1);
  }

  /**
   * Cible d'une compétence de soutien pour l'auto-combat, ou `null` s'il n'y a rien d'utile à faire maintenant.
   * Soins sous le seuil ; renforts en combat s'ils manquent (sur soi, ou un membre du groupe pour les renforts
   * d'allié) ; plumes qui manquent ; compagnon absent ; relève d'un membre mort ; cachette en combat si une autre
   * compétence de l'ordre en a besoin, et entre deux combats pour une cachette où l'on bouge (Pas d'ombre).
   */
  private supportTarget(p: Player, skill: SkillDef, def: SkillLevelDef, order: SkillDef[], inCombat: boolean, target: Monster | null = null): Player | null {
    const kinds = new Set(def.effects.map((e) => e.kind));
    const range = this.rangeOf(p, skill, this.levelOf(p, skill));
    const party = (this.partyOf(p.id) ?? [p.id]).map((id) => this.players.get(id)).filter((a): a is Player => !!a);
    const near = (a: Player) => a === p || distance(p.pos, a.pos) <= range;
    if (kinds.has("resurrect")) return party.find((a) => a.respawnAt !== null && near(a)) ?? null;
    if (kinds.has("heal") || kinds.has("potion") || (kinds.has("hot") && !kinds.has("buff"))) {
      const hasHot = (a: Player) => kinds.has("hot") && a.hots.some((h) => h.skill === skill.id);
      if (skill.target === "self" && !def.area) return p.hp / this.maxHpOf(p) < config.auto.healBelow && !hasHot(p) ? p : null;
      if (skill.target === "self") return this.woundedAlly(p, def.area!.radius, hasHot) ? p : null;
      if (def.area) return this.woundedAlly(p, range, hasHot);
      return this.woundedAlly(p, range, hasHot);
    }
    if (kinds.has("spheres")) {
      const max = def.effects.find((e) => e.kind === "spheres")!;
      // En combat, seulement quand il n'en reste plus (chaque plume coûte une incantation) ; entre deux combats, jusqu'au plein.
      return max.kind === "spheres" && p.spheres < max.max && (!inCombat || p.spheres === 0) ? p : null;
    }
    if (kinds.has("summon")) {
      const e = def.effects.find((x) => x.kind === "summon")!;
      return e.kind === "summon" && ![...this.companions.values()].some((c) => c.owner === p.id && c.type === e.companion) ? p : null;
    }
    if (kinds.has("hide")) {
      if (this.isHidden(p)) return null;
      // Pas d'ombre (on bouge caché) : entre deux combats, pour approcher la cible à couvert et ouvrir caché (choix de
      // Gauthier du 18/12/2026). Fondu dans l'ombre (immobile) : au contact, pour l'Embuscade.
      const moving = def.effects.some((e) => e.kind === "hide" && e.move);
      if (moving) return !inCombat && ![...this.monsters.values()].some((m) => m.respawnAt === null && m.aggroTarget === p.id) ? p : null;
      // Immobile une fois caché : seulement si la cible est déjà à portée de la compétence qui l'exige (Embuscade).
      const wanted = order.some((s) => {
        const lv = this.levelOf(p, s);
        if (s === skill || lv === 0 || !s.levels[lv - 1]!.needs.hidden || !this.skillReady(p, s)) return false;
        return !target || distance(p.pos, target.pos) <= this.rangeOf(p, s, lv);
      });
      return wanted && inCombat ? p : null;
    }
    if (kinds.has("ground")) {
      const g = def.effects.find((e) => e.kind === "ground")!;
      if (g.kind !== "ground") return null;
      // Land Protector : en combat, s'il ne couvre pas déjà le lanceur.
      if (g.ground === "land_protector") {
        if (!inCombat) return null;
        return [...this.grounds.values()].some((z) => z.owner === p.id && z.type === "land_protector" && distance(z.pos, p.pos) <= z.radius * 0.6) ? null : p;
      }
      // Safety Wall : un membre proche frappé au corps à corps, qui n'a pas déjà un mur sous lui.
      const covered = (a: Player) => [...this.grounds.values()].some((z) => z.type === "safety_wall" && distance(z.pos, a.pos) <= z.radius);
      const pressed = (a: Player) => [...this.monsters.values()].some((m) => m.respawnAt === null && m.aggroTarget === a.id && m.type.attackRange <= 2 && distance(m.pos, a.pos) <= 2);
      return party.find((a) => a.respawnAt === null && near(a) && pressed(a) && !covered(a)) ?? null;
    }
    // Magic Rod : quand un monstre incante sur le lanceur.
    if (def.effects.some((e) => e.kind === "buff" && e.flag === "magic_rod")) {
      if (this.hasFlag(p, "magic_rod")) return null;
      return [...this.monsters.values()].some((m) => m.casting && m.casting.target === p.id && m.casting.until - this.time < 0.6) ? p : null;
    }
    if (kinds.has("devotion")) return party.find((a) => a !== p && a.respawnAt === null && near(a) && !a.devotion) ?? null;
    if (kinds.has("cure")) {
      // Soigne un membre proche (soi compris) qui porte un des états de la compétence.
      const cures = def.effects.flatMap((e) => (e.kind === "cure" ? e.ailments : []));
      return party.find((a) => a.respawnAt === null && near(a) && cures.some((c) => this.hasAilment(a, c))) ?? null;
    }
    // Renforts : seulement en combat, sur qui ne l'a pas encore.
    if (!inCombat) return null;
    const lacks = (a: Player) => a.respawnAt === null && !a.buffs.some((b) => b.skill === skill.id && b.until > this.time);
    if (skill.target === "self") return lacks(p) ? p : null;
    return party.find((a) => near(a) && lacks(a)) ?? null;
  }

  /**
   * Soin qui blesse : comme Heal dans Ragnarok, une compétence de soin direct lancée sur un monstre d'élément
   * mort-vivant lui inflige la moitié du soin en dégâts sacrés.
   */
  private healHurts(def: SkillLevelDef, m: Monster): boolean {
    return def.effects.some((e) => e.kind === "heal") && this.monsterDefElement(m).element === "undead";
  }

  /** Multiplicateur d'élément (%) d'une compétence élémentaire contre un monstre ; `null` sans élément propre. */
  private skillElementPct(skill: SkillDef, target: Monster): number | null {
    if (!skill.element) return null;
    return elementModifier(skill.element, target.type.element, target.type.elementLevel);
  }

  /** Sort résisté par la cible alors que l'ordre d'auto-combat en offre un meilleur (ou sans aucun effet). */
  private elementResisted(p: Player, skill: SkillDef, target: Monster, order: SkillDef[]): boolean {
    const pct = this.skillElementPct(skill, target);
    if (pct === null || pct >= 100) return false;
    if (pct <= 0) return true;
    return order.some((other) => {
      if (other === skill || other.basic || other.target !== "enemy") return false;
      const lv = other.levels[this.levelOf(p, other) - 1];
      if (!lv?.effects.some((e) => e.kind === "damage" || e.kind === "dot")) return false;
      return (this.skillElementPct(other, target) ?? 100) > pct;
    });
  }

  /** `forced` : riposte en jeu manuel (2.24), sur ce monstre seul, sans repos ni liste de soutien. */
  private autoAct(p: Player, dt: number, forced?: Monster): void {
    const order = this.autoSkillOrder(p);
    if (forced) {
      if (p.sitting) this.standUp(p);
      if (p.autoTarget !== forced.id) {
        p.autoTarget = forced.id;
        p.autoPath = null;
      }
      this.fight(p, dt, order, forced, true);
      return;
    }

    // Repos (Ragnarok) : sous `restBelowPct` des PV et sans monstre engagé, s'asseoir jusqu'à tous les PV.
    const restPct = p.data.autoCombat.config.restBelowPct;
    const hpPct = (p.hp / this.maxHpOf(p)) * 100;
    if (restPct === null) p.resting = false;
    else if (hpPct < restPct) p.resting = true;
    else if (hpPct >= 100) p.resting = false;
    const engaged = p.focus !== null || [...this.monsters.values()].some((m) => m.respawnAt === null && m.aggroTarget === p.id);
    if (p.resting && !engaged) {
      if (p.autoTarget !== null) {
        p.autoTarget = null;
        p.autoPath = null;
      }
      if (!this.isInCombat(p)) this.sitDown(p);
      // En attendant de pouvoir s'asseoir, les soins restent permis (soins de l'ordre plus bas).
      if (p.sitting) return;
    } else if (!p.resting && p.sitting) {
      this.standUp(p);
    }

    let target = p.resting && !engaged ? null : this.chooseTarget(p);
    if (target && this.futileFight(p, target)) target = this.chooseTarget(p);
    if (target?.id !== p.autoTarget) {
      p.autoTarget = target?.id ?? null;
      p.autoPath = null;
    }
    if (this.autoFlyWing(p, target)) return;
    const inCombat = !!target && (target.aggroTarget === p.id || (target.taggedBy !== null && this.freeFor(target, p)));

    // Liste de soutien (Ragnarok 3) : chaque renfort qui manque est relancé, en combat comme hors combat.
    for (const id of p.data.autoCombat.config.supportOrder) {
      const skill = SKILLS_BY_ID.get(id);
      const level = skill ? this.levelOf(p, skill) : 0;
      if (!skill || level === 0 || !this.skillReady(p, skill)) continue;
      const def = skill.levels[level - 1]!;
      if (this.needsMet(p, skill, def) !== "ok") continue;
      const ally = this.supportBuffTarget(p, skill, def);
      if (ally && this.castSkill(p, skill, ally) === "ok") return;
    }

    const cfg = p.data.autoCombat.config;
    // Sur place : on ne bouge que pour une riposte ou une faille (2.24), sinon on rentre au point d'ancrage.
    const chase =
      !!target &&
      ((cfg.retaliate !== false && target.aggroTarget === p.id) || (target.rift && cfg.joinRifts !== false));
    if (!target && cfg.hunt.mode === "in_place" && !p.data.quests.auto && !p.resting && distance(p.pos, p.huntCenter) > 0.5) {
      this.walkTo(p, p.huntCenter, dt);
      return;
    }
    this.fight(p, dt, order, target, chase, inCombat);
  }

  /** Lance la première compétence utile de la barre sur `target`, sinon s'en approche (`chase` : même sur place). */
  private fight(p: Player, dt: number, order: SkillDef[], target: Monster | null, chase: boolean, inCombat = true): void {
    // Première compétence disponible de la barre, dans les conditions où elle a un sens ; l'attaque normale en dernier.
    for (const skill of order) {
      if (!this.skillReady(p, skill)) continue;
      const level = this.levelOf(p, skill);
      const def = skill.levels[level - 1]!;
      if (this.needsMet(p, skill, def) !== "ok") continue;
      if (skill.target === "enemy") {
        if (!target || distance(p.pos, target.pos) > this.reachOf(p, skill, level)) continue;
        // Piège (2.22) : posé sur le chemin d'un monstre qui arrive sur le joueur, un seul par monstre.
        if (skill.trap && !this.trapUseful(p, target)) continue;
        // Fire Wall (2.25) : dressé devant un monstre qui arrive, un seul mur par monstre.
        if (def.effects.some((e) => e.kind === "ground") && !this.fireWallUseful(p, target)) continue;
        // Spell Breaker (2.25) : seulement sur un monstre qui incante.
        if (def.effects.some((e) => e.kind === "spell_break") && !target.casting) continue;
        // Turn Undead (2.25) : seulement sur un mort-vivant.
        if (def.effects.some((e) => e.kind === "turn_undead") && this.monsterDefElement(target).element !== "undead") continue;
        if (def.needs.targetHpBelowPct && (target.hp / target.maxHp) * 100 > def.needs.targetHpBelowPct) continue;
        // Compétences payées en pièces (Frappe dorée, Charge du chariot) : pas pour achever un monstre presque mort.
        if (def.needs.currency && (target.hp / target.maxHp) * 100 <= AUTO_PAID_SKILL_MIN_HP_PCT) continue;
        // Élément : dans Ragnarok, le joueur choisit le sort selon le monstre. L'auto saute un sort que la cible
        // résiste quand l'ordre en contient un d'un meilleur élément contre elle (et un sort sans effet toujours).
        if (this.elementResisted(p, skill, target, order)) continue;
        // Compétences sans dégâts (états, affaiblissements, marque) : pas deux fois sur le même monstre.
        if (!def.effects.some((e) => e.kind === "damage" || e.kind === "dot") && this.alreadyAffected(target, skill, def)) continue;
        if (this.castSkill(p, skill, target) === "ok") return;
        continue;
      }
      const ally = this.supportTarget(p, skill, def, order, inCombat, target);
      if (ally && this.castSkill(p, skill, ally) === "ok") return;
      // Personne à soigner : un soin direct sert d'attaque contre un mort-vivant à portée.
      if (!ally && target && this.healHurts(def, target) && distance(p.pos, target.pos) <= this.rangeOf(p, skill, level)) {
        if (this.castSkill(p, skill, target) === "ok") return;
      }
    }

    // Aucune compétence lancée : s'approcher de la cible jusqu'à la plus courte portée offensive de l'ordre.
    if (!target || (p.data.autoCombat.config.hunt.mode === "in_place" && !p.data.quests.auto && !chase)) return;
    // Caché sans pouvoir bouger (Fondu dans l'ombre) et la cible hors de portée : l'auto sort de l'ombre pour la rejoindre.
    if (this.isHidden(p) && !p.hiddenMove && distance(p.pos, target.pos) > this.autoReach(p, order)) {
      p.hiddenUntil = 0;
      p.selfDirty = true;
    }
    if (this.hasFlag(p, "immobile") || this.hasAilment(p, "root") || (this.isHidden(p) && !p.hiddenMove)) return;
    const reach = this.autoReach(p, order);
    const engage = Math.max(0.5, reach - config.auto.rangeMargin);
    if (distance(p.pos, target.pos) <= engage) {
      p.autoPath = null;
      return;
    }
    if (!p.autoPath || p.autoPath.length === 0 || this.time >= p.nextRepathAt) {
      p.autoPath = findPath(this.zone.info, p.pos, target.pos);
      p.nextRepathAt = this.time + config.auto.repathInterval;
      if (!p.autoPath) {
        p.unreachable.set(target.id, this.time + config.auto.unreachableCooldown);
        p.autoTarget = null;
        return;
      }
    }
    // Avance, mais s'arrête dès qu'on est à portée.
    this.followPath(p, p.autoPath, this.playerSpeed(p), dt, () => distance(p.pos, target.pos) <= engage);
  }

  /** Le monstre porte déjà l'effet de cette compétence sans dégâts (affaiblissement, état, marque, provocation). */
  private alreadyAffected(m: Monster, skill: SkillDef, def: SkillLevelDef): boolean {
    for (const e of def.effects) {
      if (e.kind === "debuff" && m.debuffs.some((d) => d.skill === skill.id && d.until > this.time)) return true;
      if (e.kind === "ailment" && this.hasAilment(m, e.ailment)) return true;
      if (e.kind === "mark" && m.marked) return true;
      if (e.kind === "steal" && m.stolen) return true;
      if (e.kind === "mug" && m.mugged) return true;
    }
    return false;
  }

  /**
   * Fait avancer une entité le long d'un chemin, à `speed` tuiles/s pendant `dt`.
   * Les points atteints sont retirés du chemin. `stop` interrompt l'avance.
   */
  private followPath(
    e: Player | Monster,
    path: Vec2[],
    speed: number,
    dt: number,
    stop?: () => boolean,
    radius?: number,
  ): void {
    // Confusion : le pas part au hasard ; le chemin reprend ensuite depuis là (ou sera recalculé).
    const confused = this.confusedDir(e);
    if (confused) {
      e.facing = Math.atan2(confused.y, confused.x);
      e.pos = stepMovement(this.zone.info, e.pos, confused, dt, speed, radius);
      return;
    }
    let budget = speed * dt;
    while (path.length > 0 && budget > 1e-9) {
      if (stop?.()) return;
      const wp = path[0]!;
      const d = distance(e.pos, wp);
      if (d <= budget) {
        if (!collides(this.zone.info, wp, radius)) e.pos = { x: wp.x, y: wp.y };
        budget -= d;
        path.shift();
        continue;
      }
      const dir = { x: (wp.x - e.pos.x) / d, y: (wp.y - e.pos.y) / d };
      e.facing = Math.atan2(dir.y, dir.x);
      const next = stepMovement(this.zone.info, e.pos, dir, budget / speed, speed, radius);
      if (next.x === e.pos.x && next.y === e.pos.y) {
        // Bloqué contre un coin : on abandonne ce chemin, il sera recalculé.
        path.length = 0;
        return;
      }
      e.pos = next;
      budget = 0;
    }
  }

  // -------------------------------------------------------------------------
  // Monstres
  // -------------------------------------------------------------------------

  /**
   * Le monstre perd sa cible (hors de poursuite, morte ou partie), comme dans Ragnarok : il garde
   * ses PV et ses effets, reste où il est et reprend son errance ; l'attribution est levée.
   */
  private loseTarget(m: Monster): void {
    m.aggroTarget = null;
    m.taggedBy = null;
    m.path = null;
  }

  private respawnMonster(m: Monster): void {
    this.clearMonsterState(m);
    this.clearAilments(m);
    m.hp = m.maxHp;
    if (m.type.mvp) m.spawn = this.randomBossSpot();
    m.pos = { ...m.spawn };
    m.respawnAt = null;
    m.aggroTarget = null;
    m.taggedBy = null;
    m.path = null;
    m.nextAttackAt = this.time;
    this.events.push({ t: "event", kind: "respawn", target: m.id });
    if (m.type.mvp) this.onBossSpawn(m);
  }

  /** Vitesse de déplacement, accélération et ralentissements compris (tuiles/s). */
  private monsterSpeed(m: Monster): number {
    const base = this.time < m.hasteUntil ? m.type.speed * (1 + m.hasteSpeedPct / 100) : m.type.speed;
    // Malédiction : demi-vitesse au plus (Ragnarok).
    const curse = this.hasAilment(m, "curse") ? 0.5 : 1;
    return base * curse * (1 - this.monsterDebuffPct(m, "speed") / 100);
  }

  /** Insectes et démons voient les joueurs cachés (Ragnarok), les boss aussi. */
  private seesHidden(m: Monster): boolean {
    return m.type.race === "insect" || m.type.race === "demon" || m.type.boss;
  }

  /** Oublie camouflage, garde, accélération et incantation (abandon, mort, réapparition). */
  private clearMonsterState(m: Monster): void {
    m.hidden = false;
    m.guardUntil = 0;
    m.hasteUntil = 0;
    m.powerUntil = 0;
    m.casting = null;
  }

  /** Joueur vivant le plus proche à `range` tuiles au plus de `pos`, visible pour ce monstre. */
  private nearestPlayer(pos: Vec2, range: number, m?: Monster): Player | null {
    let best: Player | null = null;
    let bestDist = range;
    for (const p of this.players.values()) {
      if (p.respawnAt !== null) continue;
      if (m && this.isHidden(p) && !this.seesHidden(m)) continue;
      const d = distance(pos, p.pos);
      if (d <= bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  /** Entraide : les congénères `assist` sans cible, à portée de vue, viennent frapper l'agresseur. */
  private callAssist(m: Monster, attacker: Player): void {
    for (const o of this.monsters.values()) {
      if (o === m || o.type.id !== m.type.id || !o.type.ai.assist) continue;
      if (o.respawnAt !== null || o.aggroTarget !== null) continue;
      if (distance(o.pos, m.pos) > o.type.viewRange) continue;
      o.aggroTarget = attacker.id;
    }
  }

  /** Sensibles aux incantations : un monstre au repos se jette sur le joueur qui lance une compétence près de lui. */
  private alertCastSensors(p: Player): void {
    for (const m of this.monsters.values()) {
      if (!m.type.ai.castSensor || m.respawnAt !== null || m.aggroTarget !== null) continue;
      if (distance(m.pos, p.pos) <= m.type.viewRange) m.aggroTarget = p.id;
    }
  }

  private updateMonster(m: Monster, dt: number): void {
    const radius = config.monster.radius;
    this.tickMonsterEffects(m);
    if (m.respawnAt !== null) return;
    // Étourdi, gelé, pétrifié, endormi : n'agit plus.
    if (this.incapacitated(m)) return;
    const rooted = this.hasAilment(m, "root");
    const silenced = this.hasAilment(m, "silence");

    // Incantation d'une compétence en cours : le monstre attend, puis la déclenche.
    if (m.casting) {
      if (this.time < m.casting.until) return;
      const { skill, target } = m.casting;
      m.casting = null;
      // Entré dans un Land Protector pendant l'incantation (2.25) : la compétence échoue.
      if (this.landProtected(m.pos)) return;
      this.applyMonsterSkill(m, skill, target ? (this.players.get(target) ?? null) : null, true);
      return;
    }

    // Agressif : prend pour cible le joueur vivant le plus proche à portée de vue.
    if (m.aggroTarget === null && m.type.ai.aggressive) {
      const prey = this.nearestPlayer(m.pos, m.type.viewRange, m);
      if (prey) m.aggroTarget = prey.id;
    }

    // Homoncule visé (2.21) : poursuite et attaque normale.
    if (m.aggroTarget !== null && !this.players.has(m.aggroTarget)) {
      const h = [...this.homuns.values()].find((x) => x.id === m.aggroTarget);
      if (h) {
        this.monsterVsHomun(m, h, dt);
        return;
      }
    }

    // Combat : poursuivre et frapper la cible tant qu'elle reste à portée de poursuite (Ragnarok : pas de laisse).
    if (m.aggroTarget !== null) {
      const target = this.players.get(m.aggroTarget);
      const lost =
        !target ||
        target.respawnAt !== null ||
        (this.isHidden(target) && !this.seesHidden(m)) ||
        distance(m.pos, target.pos) > m.type.chaseRange;
      if (lost) {
        this.loseTarget(m);
      } else {
        const d = distance(m.pos, target.pos);
        if (d <= m.type.attackRange) {
          m.path = null;
          m.facing = Math.atan2(target.pos.y - m.pos.y, target.pos.x - m.pos.x);
          if (this.time >= m.nextAttackAt) {
            // Ralenti (Entraves de Loki, Complainte d'oubli) : attaque moins souvent.
            const quicken = this.time < m.powerUntil ? 1 + m.powerAspdPct / 100 : 1;
            m.nextAttackAt = this.time + m.type.attackCooldown / (1 - this.monsterDebuffPct(m, "speed") / 100) / quicken;
            if (silenced || !this.tryMonsterSkill(m, "attack", target)) this.strikePlayer(m, target, null);
          }
        } else if (!m.type.ai.immobile && !rooted) {
          if (!silenced) this.rollMonsterSkills(m, "chase", target);
          if (m.casting) return;
          if (!m.path || m.path.length === 0 || this.time >= m.nextRepathAt) {
            m.path = findPath(this.zone.info, m.pos, target.pos, radius);
            m.nextRepathAt = this.time + config.auto.repathInterval;
            // Ragnarok (« rudeattacked ») : frappé sans pouvoir rejoindre son agresseur, le boss se téléporte.
            if (!m.path && !silenced && this.tryMonsterSkill(m, "chase", target, (k) => k === "teleport")) return;
          }
          if (m.path) this.followPath(m, m.path, this.monsterSpeed(m), dt, () => distance(m.pos, target.pos) <= m.type.attackRange, radius);
        }
        return;
      }
    }

    if (!silenced) this.rollMonsterSkills(m, "idle", null);
    if (m.casting || m.type.ai.immobile || rooted) return;

    // Serviteur : erre autour de son boss, qu'il suit, et reprend la cible de celui-ci.
    if (m.escortOf) {
      const boss = this.monsters.get(m.escortOf);
      if (boss && boss.respawnAt === null) {
        m.spawn = { ...boss.pos };
        if (boss.aggroTarget !== null) m.aggroTarget = boss.aggroTarget;
        if (distance(m.pos, boss.pos) > config.boss.escortLeash) {
          if (!m.path || m.path.length === 0 || this.time >= m.nextRepathAt) {
            m.path = findPath(this.zone.info, m.pos, boss.pos, radius);
            m.nextRepathAt = this.time + config.auto.repathInterval;
          }
          if (m.path) this.followPath(m, m.path, this.monsterSpeed(m), dt, () => distance(m.pos, boss.pos) <= config.boss.escortLeash / 2, radius);
          return;
        }
      }
    }

    // Errance : alterner marche au hasard et pause, sans trop s'éloigner.
    if (this.time >= m.wanderUntil) {
      const [minPhase, maxPhase] = config.monster.wanderPhase;
      m.wanderUntil = this.time + minPhase + this.rng() * (maxPhase - minPhase);
      const fromSpawn = distance(m.pos, m.spawn);
      if (fromSpawn > config.monster.wanderRadius) {
        m.wanderDir = { x: (m.spawn.x - m.pos.x) / fromSpawn, y: (m.spawn.y - m.pos.y) / fromSpawn };
      } else if (this.rng() < 0.5) {
        m.wanderDir = { x: 0, y: 0 };
      } else {
        const angle = this.rng() * Math.PI * 2;
        m.wanderDir = { x: Math.cos(angle), y: Math.sin(angle) };
      }
    }
    const wander = this.confusedDir(m) ?? m.wanderDir;
    if (wander.x !== 0 || wander.y !== 0) {
      m.facing = Math.atan2(wander.y, wander.x);
      m.pos = stepMovement(this.zone.info, m.pos, wander, dt, m.type.speed * 0.5 * (this.hasAilment(m, "curse") ? 0.5 : 1), radius);
    }
  }

  /** Hors combat (poursuite, repos) : un jet par seconde sur les compétences de cet état. */
  private rollMonsterSkills(m: Monster, state: "chase" | "idle", target: Player | null): void {
    if (this.time < m.nextSkillRollAt) return;
    m.nextSkillRollAt = this.time + 1;
    this.tryMonsterSkill(m, state, target);
  }

  /**
   * Tente les compétences de l'état, dans l'ordre de la fiche : la première prête dont le jet réussit
   * est lancée (ou mise en incantation). Renvoie vrai si une compétence part.
   */
  private tryMonsterSkill(
    m: Monster,
    state: "attack" | "chase" | "idle",
    target: Player | null,
    only: (kind: MonsterSkill["effect"]["kind"]) => boolean = (k) => k !== "teleport",
  ): boolean {
    // Land Protector (2.25) : aucune compétence de monstre dans la zone.
    if (this.landProtected(m.pos)) return false;
    for (const skill of m.type.skills) {
      if (!skill.states.includes(state) || !only(skill.effect.kind)) continue;
      // Ragnarok : une même compétence peut figurer plusieurs fois (états différents), recharge par entrée.
      const key = `${skill.id}:${m.type.skills.indexOf(skill)}`;
      if (this.time < (m.skillReadyAt.get(key) ?? 0)) continue;
      if (skill.hpBelowPct !== undefined && (m.hp / m.maxHp) * 100 >= skill.hpBelowPct) continue;
      const e = skill.effect;
      if (e.kind === "cloak" && m.hidden) continue;
      if (e.kind === "guard" && this.time < m.guardUntil) continue;
      if (e.kind === "haste" && this.time < m.hasteUntil) continue;
      if (e.kind === "power" && this.time < m.powerUntil) continue;
      if ((e.kind === "attack" || e.kind === "decrease_agi") && !target) continue;
      if (e.kind === "attack" && target && distance(m.pos, target.pos) > (e.range ?? m.type.attackRange) + 0.5) continue;
      if (e.kind === "decrease_agi" && target && target.buffs.some((b) => b.skill === skill.id && b.until > this.time)) continue;
      if (e.kind === "summon" && (!m.type.escortType || this.escortsOf(m).length > e.below)) continue;
      if (e.kind === "call" && this.escortsOf(m).length === 0) continue;
      if (e.kind === "heal" && m.hp >= m.maxHp) continue;
      if (this.rng() * 1000 >= skill.ratePermil) continue;
      m.skillReadyAt.set(key, this.time + skill.delayMs / 1000);
      const targetId = e.kind === "attack" || e.kind === "decrease_agi" ? target!.id : null;
      this.events.push({ t: "event", kind: "skill", source: m.id, target: targetId ?? m.id, skill: skill.id });
      if (skill.castMs > 0) {
        m.casting = { skill, target: targetId, until: this.time + skill.castMs / 1000 };
      } else {
        this.applyMonsterSkill(m, skill, target);
      }
      return true;
    }
    return false;
  }

  private applyMonsterSkill(m: Monster, skill: MonsterSkill, target: Player | null, cast = false): void {
    const effect = skill.effect;
    switch (effect.kind) {
      case "summon": {
        const type = m.type.escortType;
        if (!type) return;
        const missing = effect.count - this.escortsOf(m).length;
        for (let i = 0; i < missing; i++) {
          const angle = this.rng() * Math.PI * 2;
          const spot = { x: m.pos.x + Math.cos(angle) * config.boss.escortRing, y: m.pos.y + Math.sin(angle) * config.boss.escortRing };
          const o = this.addMonster(type, this.isValidPosition(spot) ? spot : m.pos);
          o.escortOf = m.id;
          o.aggroTarget = m.aggroTarget;
        }
        return;
      }
      case "call":
        for (const o of this.escortsOf(m)) {
          const angle = this.rng() * Math.PI * 2;
          const spot = { x: m.pos.x + Math.cos(angle) * config.boss.escortRing, y: m.pos.y + Math.sin(angle) * config.boss.escortRing };
          o.pos = this.isValidPosition(spot) ? spot : { ...m.pos };
          o.path = null;
        }
        return;
      case "teleport": {
        m.pos = this.randomBossSpot();
        m.spawn = { ...m.pos };
        this.loseTarget(m);
        for (const o of this.escortsOf(m)) {
          o.pos = { ...m.pos };
          o.aggroTarget = null;
          o.path = null;
        }
        return;
      }
      case "heal": {
        const st = monsterStats(m.type);
        // Soin de Ragnarok : (niveau + INT) / 8 × (4 + 8 × niveau de compétence), palier lissé.
        const amount = Math.min(m.maxHp - m.hp, healAmount(m.type.level, st.attributes.int, 4 + 8 * effect.level));
        if (amount <= 0) return;
        m.hp += amount;
        this.events.push({ t: "event", kind: "heal", target: m.id, source: m.id, amount, skill: skill.id });
        return;
      }
      case "power":
        m.powerUntil = this.time + effect.durationMs / 1000;
        m.powerAtkPct = effect.atkPct;
        m.powerAspdPct = effect.aspdPct;
        return;
      case "decrease_agi": {
        if (!target || target.respawnAt !== null) return;
        const until = this.time + effect.durationMs / 1000;
        target.buffs = target.buffs.filter((b) => b.skill !== skill.id);
        target.buffs.push({ skill: skill.id, stat: "agi", amount: -effect.agi, until });
        target.buffs.push({ skill: skill.id, stat: "moveSpeedPct", amount: -effect.speedPct, until });
        this.refreshStats(target);
        return;
      }
      case "cloak":
        m.hidden = true;
        // Une cible qui ne le voit plus le perd ; l'auto-combat l'oublie.
        for (const p of this.players.values()) {
          if (p.focus === m.id) p.focus = null;
          if (p.autoTarget === m.id) p.autoTarget = null;
        }
        return;
      case "guard":
        m.guardUntil = this.time + effect.durationMs / 1000;
        m.guardBlockPct = effect.blockPct;
        return;
      case "haste":
        m.hasteUntil = this.time + effect.durationMs / 1000;
        m.hasteAgi = effect.agi;
        m.hasteSpeedPct = effect.speedPct;
        return;
      case "attack": {
        if (effect.area?.at !== "self" && (!target || target.respawnAt !== null || distance(m.pos, target.pos) > (effect.range ?? m.type.attackRange) + 0.5)) return;
        // Zone : tous les joueurs vivants autour de la cible (ou du monstre), la cible d'abord.
        const victims: Player[] = target && target.respawnAt === null ? [target] : [];
        if (effect.area) {
          const center = effect.area.at === "self" ? m.pos : target!.pos;
          for (const p of this.players.values()) {
            if (p === target || p.respawnAt !== null || distance(center, p.pos) > effect.area.radius) continue;
            if (this.isHidden(p) && !this.seesHidden(m)) continue;
            victims.push(p);
          }
        }
        for (const v of victims) {
          // Magic Rod (2.25) : seulement la cible d'une compétence incantée.
          for (let i = 0; i < effect.hits && v.respawnAt === null; i++) this.strikePlayer(m, v, effect, cast && v === target);
          if (effect.breaks && v.respawnAt === null && this.rng() * 100 < effect.breaks.chancePct) this.breakEquipment(v, effect.breaks.slot);
        }
        return;
      }
    }
  }

  /** Panne d'équipement (Brise-arme, Brise-armure) : l'objet ne compte plus pendant `BREAK_MS` (contrat 2.13). */
  private breakEquipment(p: Player, slot: "weapon" | "armor"): void {
    if (!p.data.equipment[slot]) return;
    p.broken.set(slot, this.time + BREAK_MS / 1000);
    this.refreshStats(p);
  }

  /**
   * Frappe d'un monstre sur un joueur. Attaque normale (`skill` nul) : HIT contre FLEE (moins de FLEE à plus
   * de 2 assaillants), esquive parfaite, élément neutre. Compétence : touche toujours, à son ratio et son élément.
   * Défenses du joueur (contrat 2.11) : riposte (Riposte de Thrúd), blocage au bouclier, barrière, réductions
   * (Manteau de seiðr, Mur de boucliers, races, éléments), renvoi de mêlée, protection d'un allié (Serment du gardien).
   */
  private strikePlayer(m: Monster, p: Player, skill: Extract<MonsterSkill["effect"], { kind: "attack" }> | null, spell = false): void {
    // Attaquer révèle un monstre camouflé.
    m.hidden = false;
    const melee = m.type.attackRange <= 2;
    p.lastDamagedAt = this.time;
    this.standUp(p);
    // Safety Wall (2.25) : le mur sous le joueur bloque les coups de mêlée tant qu'il lui en reste.
    if (melee && !spell && !skill?.magic) {
      const wall = this.safetyWallBlocks(p);
      if (wall) {
        this.events.push({ t: "event", kind: "blocked", target: p.id, source: m.id, skill: wall.skill.id });
        return;
      }
    }
    // Riposte de Thrúd : pare une attaque normale de mêlée et riposte d'un coup critique.
    if (!skill && melee && this.hasFlag(p, "counter")) {
      p.buffs = p.buffs.filter((b) => b.flag !== "counter");
      this.refreshStats(p);
      this.events.push({ t: "event", kind: "blocked", target: p.id, source: m.id, skill: "thrud_counter" });
      this.basicAttack(p, m, { forceCrit: true });
      return;
    }
    // Rempart de chêne : chance de bloquer, bouclier porté.
    if (p.stats.derived.blockPct > 0 && p.data.equipment.shield && this.rng() * 100 < p.stats.derived.blockPct) {
      this.events.push({ t: "event", kind: "blocked", target: p.id, source: m.id, skill: "oak_wall" });
      return;
    }
    const attackElement = skill?.element ?? "neutral";
    const defElement = this.playerDefElement(p);
    let elementPct = elementModifier(attackElement, defElement.element, defElement.level);
    if (elementPct <= 0) return;
    // Âmes portées : dégâts reçus réduits selon la race du monstre et l'élément de la frappe.
    const fromRace = Math.min(100, (p.souls.reduceFromRace[m.type.race] ?? 0) + (p.passives.raceDamage[m.type.race] ?? 0));
    const fromElement = Math.min(100, (p.souls.reduceFromElement[attackElement] ?? 0) + (p.passives.elementResist[attackElement] ?? 0));
    elementPct = Math.floor((((elementPct * (100 - fromRace)) / 100) * (100 - fromElement)) / 100);
    const st = monsterStats(m.type);
    // Maudit : ATK −25 % (Ragnarok).
    const keep =
      (1 - this.monsterDebuffPct(m, "attack") / 100) * (this.hasAilment(m, "curse") ? 0.75 : 1) * (this.time < m.powerUntil ? 1 + m.powerAtkPct / 100 : 1);
    // Aveuglé : HIT réduit d'un quart (Ragnarok).
    const blind = this.hasAilment(m, "blind") ? 0.75 : 1;
    const attacker: PhysicalAttacker = {
      kind: "monster",
      atkMin: Math.floor(st.atkMin * keep),
      atkMax: Math.floor(st.atkMax * keep),
      hit: Math.floor(st.hit * blind),
    };
    let attackers = 0;
    for (const o of this.monsters.values()) if (o.respawnAt === null && o.aggroTarget === p.id) attackers++;
    const defender = this.playerDefender(p);
    // Compétence magique de boss (contrat 2.13) : base = ATK du monstre, défendue par la MDEF au lieu de la DEF.
    const out: ReturnType<typeof physicalAttack> = skill?.magic
      ? {
          result: "hit",
          crit: false,
          amount: magicAttack({ matkMin: attacker.atkMin, matkMax: attacker.atkMax }, defender, { ratioPct: skill.ratioPct, multiplierPct: elementPct }, this.rng),
        }
      : physicalAttack(
          attacker,
          defender,
          { ratioPct: skill?.ratioPct ?? 100, basic: skill === null, multiplierPct: elementPct, flee: fleeUnderPressure(defender.flee, attackers) },
          this.rng,
        );
    if (out.result === "miss") {
      this.events.push({ t: "event", kind: "miss", target: p.id, source: m.id, ...(out.perfect ? { perfect: true as const } : {}) });
      return;
    }
    let amount = out.amount;
    // Réductions : toutes les frappes, puis à distance, puis Protection de Frigg (fixe, morts-vivants et démons).
    amount = Math.floor((amount * (100 - p.stats.derived.damageReductionPct)) / 100);
    if (!melee) amount = Math.floor((amount * (100 - p.stats.derived.rangedReductionPct)) / 100);
    amount = Math.max(1, amount - (p.passives.raceReduce[m.type.race] ?? 0));
    // Magic Rod (2.25) : la compétence incantée est annulée, 20 % par niveau de ses dégâts rendus en PV.
    if (spell && this.hasFlag(p, "magic_rod")) {
      const rod = p.buffs.find((b) => b.flag === "magic_rod")!;
      p.buffs = p.buffs.filter((b) => b !== rod);
      const lv = rod.skill ? this.levelOf(p, SKILLS_BY_ID.get(rod.skill)!) : 1;
      this.events.push({ t: "event", kind: "blocked", target: p.id, source: m.id, skill: rod.skill ?? "magic_rod" });
      this.healPlayer(p, Math.floor((amount * 20 * Math.max(1, lv)) / 100), p.id, rod.skill ?? null, true);
      p.selfDirty = true;
      return;
    }
    // Mimétisme de Loki : la compétence d'attaque subie est copiée pour l'attaque normale suivante.
    if (skill && p.passives.mimic) p.mimic = { ratioPct: skill.ratioPct, hits: skill.hits, ...(skill.element ? { element: skill.element } : {}) };
    // Serment du gardien : le protecteur encaisse à la place, s'il est vivant et assez près.
    let victim = p;
    if (p.devotion && p.devotion.until > this.time) {
      const by = this.players.get(p.devotion.by);
      if (by && by.respawnAt === null && distance(by.pos, p.pos) <= p.devotion.range) victim = by;
    }
    // Voile des dísir : la barrière absorbe d'abord.
    if (victim.barrier && victim.barrier.until > this.time && victim.barrier.hits > 0) {
      const absorbed = Math.min(amount, victim.barrier.hp);
      victim.barrier.hp -= absorbed;
      victim.barrier.hits--;
      amount -= absorbed;
      if (victim.barrier.hp <= 0 || victim.barrier.hits <= 0) {
        victim.barrier = null;
        victim.buffs = victim.buffs.filter((b) => b.skill !== "disir_veil");
        victim.selfDirty = true;
      }
      if (amount <= 0) {
        this.events.push({ t: "event", kind: "blocked", target: victim.id, source: m.id, skill: "disir_veil" });
        return;
      }
    }
    amount = Math.min(amount, Math.ceil(victim.hp));
    victim.hp -= amount;
    victim.lastDamagedAt = this.time;
    this.events.push({ t: "event", kind: "damage", target: victim.id, source: m.id, amount });
    // Effets d'état (contrat 2.12) : le coup réveille et dégèle ; la compétence peut infliger un état ;
    // les âmes du joueur frappé peuvent en infliger un au monstre.
    if (amount > 0) this.breakOnDamage(victim);
    if (skill?.ailment && victim.hp > 0) this.applyAilment(victim, skill.ailment.id, skill.ailment.chancePct, null, m);
    if (melee && victim.hp > 0) this.soulInflict(victim, m, "hit_taken");
    // Bouclier de Svalinn : renvoie une part des dégâts de mêlée.
    if (melee && victim.stats.derived.reflectPct > 0 && m.hp > 0) {
      const back = Math.max(1, Math.floor((amount * victim.stats.derived.reflectPct) / 100));
      this.damageMonster(m, victim, back, "svalinn_shield");
    }
    // Riposte venimeuse : une chance sur deux de riposter par une Morsure de vipère.
    if (melee && victim.poisonReactLeft > 0 && this.hasFlag(victim, "poison_react") && m.hp > 0 && this.rng() < 0.5) {
      victim.poisonReactLeft--;
      const bite = SKILLS_BY_ID.get("viper_bite")!;
      const lv = Math.max(1, this.levelOf(victim, bite));
      this.applySkill(victim, bite, lv, m, true);
    }
    if (victim.hp <= 0) this.killPlayer(victim, m.id);
  }
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** Regroupe les passifs de la classe active pour la simulation. */
function passiveSet(all: PassiveEffect[]): PassiveSet {
  const out: PassiveSet = {
    all,
    procs: [],
    raceAtk: {},
    raceReduce: {},
    raceDamage: {},
    elementResist: {},
    regenFlat: 0,
    regenPermil: 0,
    rangeBonus: [],
    shopPct: 0,
    currencyPct: 0,
    potionPct: 0,
    loot: { weapon: 0, potion: 0 },
    ravenAtk: 0,
    companionPct: 0,
    raven: false,
    mimic: false,
    craftPct: { weapon: 0, armor: 0, potion: 0 },
    skillBoost: new Map(),
    lowHp: [],
    hand: { right: 50, left: 30 },
  };
  const add = (into: Partial<Record<string, number>>, keys: readonly string[], v: number) => {
    for (const k of keys) into[k] = (into[k] ?? 0) + v;
  };
  for (const e of all) {
    switch (e.kind) {
      case "proc":
        out.procs.push(e);
        break;
      case "raceAtk":
        add(out.raceAtk, e.races, e.atk);
        break;
      case "raceReduce":
        add(out.raceReduce, e.races, e.flat);
        break;
      case "raceDamage":
        add(out.raceDamage, e.races, e.pct);
        break;
      case "elementResist":
        add(out.elementResist, [e.element], e.pct);
        break;
      case "regen":
        out.regenFlat += e.flat;
        out.regenPermil += e.maxHpPermil;
        break;
      case "range":
        out.rangeBonus.push({ tiles: e.tiles, weapons: e.weapons });
        break;
      case "shopPct":
        out.shopPct = Math.max(out.shopPct, e.pct);
        break;
      case "currencyPct":
        out.currencyPct += e.pct;
        break;
      case "potionPct":
        out.potionPct += e.pct;
        break;
      case "lootPct":
        out.loot[e.scope] += e.pct;
        break;
      case "ravenAtk":
        out.ravenAtk += e.flat;
        break;
      case "companionPct":
        out.companionPct += e.pct;
        break;
      case "raven":
        out.raven = true;
        break;
      case "mimic":
        out.mimic = true;
        break;
      case "craftPct":
        if (e.only === "potion") out.craftPct.potion += e.pct;
        else {
          if (e.only !== "armor") out.craftPct.weapon += e.pct;
          if (e.only !== "weapon") out.craftPct.armor += e.pct;
        }
        break;
      case "skillBoost":
        out.skillBoost.set(e.skill, { pct: e.pct, hitPct: e.hitPct });
        break;
      case "lowHp":
        out.lowHp.push(e);
        break;
      case "hand":
        out.hand[e.hand] = Math.max(out.hand[e.hand], e.pct);
        break;
      case "stat":
      case "cart":
        break;
    }
  }
  // Remplacements d'abord dans l'ordre : triple coup avant double frappe.
  out.procs.sort((a, b) => (b.hits ?? 0) - (a.hits ?? 0));
  return out;
}
