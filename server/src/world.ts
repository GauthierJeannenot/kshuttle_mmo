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
  BUILD_ROLE,
  EFFECT_TICK_MS,
  GLOBAL_COOLDOWN_MS,
  LIMITS,
  NPC,
  PARTY,
  type NpcRole,
  type AutoCombatConfig,
  type Build,
  type EntityId,
  type EntityState,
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
  SIZE_MODIFIER,
  FORGE_ELEMENT_STONES,
  type Element,
  type Recipe,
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
  wornItems,
  type CharacterData,
} from "./character.ts";
import {
  craftBaseChance,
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
import { RECIPES, RECIPES_BY_ID } from "./content/recipes.ts";
import { config } from "./config.ts";
import { equipmentDef, ITEMS_BY_ID, POTION_COOLDOWN_MS, slottedEquipmentOfZone, type ConsumableDef } from "./content/items.ts";
import { HUNTS, tierKills } from "./content/hunts.ts";
import { LOOT_TABLES } from "./content/loot.ts";
import { SHOP_BY_ITEM } from "./content/shop.ts";
import { MONSTER_TYPES_BY_ID, monsterStats, type MonsterSkill, type MonsterType } from "./content/monsters.ts";
import { elementModifier, PLAYER_DEF_ELEMENT } from "./combat/element.ts";
import { xpFactor, xpToNext } from "./content/progression.ts";
import { defaultSkillOrder, skillUsableBy, SKILLS_BY_ID, type DamageType, type SkillDef } from "./content/skills.ts";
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
import type { PlayerStats, StatBonus } from "./combat/stats.ts";
import { findPath } from "./pathfinding.ts";
import { advanceQuests, currentQuest, QUEST_GIVER_ZONE, ensureQuests, nextQuestReset, questReward, questTarget, toDailyQuest } from "./quests.ts";
import { distance, gateAt, gateToward, monsterZone, type Gate, type Zone } from "./zone.ts";

export type GameEvent = Extract<ServerMessage, { t: "event" }>;
export type PrivateMessage = Extract<
  ServerMessage,
  { t: "loot" | "hunt_reward" | "quest_reward" | "rejected" | "craft_result" | "refine_result" | "affix_result" | "salvage_result" }
>;
export type Announcement = Extract<ServerMessage, { t: "announce" }>;

/** Un joueur vient d'entrer dans une porte : la passerelle le fait changer de zone. */
export interface ZoneTransfer {
  playerId: EntityId;
  gate: Gate;
}

/** Soin sur la durée reçu ; temps de simulation (s). */
interface Hot {
  skill: SkillId;
  source: EntityId;
  perTick: number;
  ticksLeft: number;
  nextTickAt: number;
  until: number;
}

/** Dégâts sur la durée subis par un monstre ; `perTick` avant la défense (`type` dit laquelle). */
interface Dot {
  skill: SkillId;
  source: EntityId;
  type: "physical" | "magic";
  perTick: number;
  ticksLeft: number;
  nextTickAt: number;
}

/** Affaiblissement d'un monstre ; `until` en temps de simulation (s). */
interface Debuff {
  skill: SkillId;
  stat: "attack" | "defense";
  pct: number;
  until: number;
}

/** Renfort actif ; `until` en temps de simulation (s), converti en temps serveur dans `self`. */
interface Buff {
  skill: SkillId;
  stat: StatKey;
  amount: number;
  until: number;
}

export interface Player {
  id: EntityId;
  kind: "player";
  characterId: number;
  name: string;
  /** Données persistantes (niveau, XP, inventaire...). `pos` et `hp` y sont recopiés à la sauvegarde. */
  data: CharacterData;
  pos: Vec2;
  facing: number;
  /** PV, éventuellement fractionnaires (régénération) ; arrondis à l'envoi. */
  hp: number;
  /** Stats du build actif, équipement et renforts compris (recalculées par `refreshStats`). */
  stats: PlayerStats;
  /** Effets des âmes portées (recalculés par `refreshStats`). */
  souls: WornSoulEffects;
  /** Incantation en cours ; `until` en temps de simulation (s). */
  casting: { skill: SkillDef; target: Player | Monster; until: number } | null;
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
  /** Monstres jugés inaccessibles, ignorés jusqu'à l'instant donné. */
  unreachable: Map<EntityId, number>;

  /** Fin de recharge par compétence (temps de simulation, s). */
  cooldowns: Map<SkillId, number>;
  globalCooldownUntil: number;
  /** Fin de la recharge commune des potions (temps de simulation, s). */
  itemCooldownUntil: number;

  /** À renvoyer au joueur : `self`, `inventory` et `storage`. */
  selfDirty: boolean;
  inventoryDirty: boolean;
  storageDirty: boolean;
  /** Quêtes automatisées : type de monstre chassé en ce moment (remplace le filtre de l'auto-combat). */
  questHunt: MonsterTypeId | null;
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
  /** Le monstre rentre à son point d'apparition (après avoir abandonné une poursuite). */
  returning: boolean;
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
  /** Prochain jet des compétences hors combat (poursuite, repos), une fois par seconde. */
  nextSkillRollAt: number;
  /** Compétence de monstre en cours d'incantation. */
  casting: { skill: MonsterSkill; target: EntityId | null; until: number } | null;
}

export type SkillResult = "ok" | RejectReason;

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
}

/** Membres du groupe d'un joueur, lui compris ; `null` s'il n'a pas de groupe. */
export type PartyResolver = (id: EntityId) => readonly EntityId[] | null;

export class World {
  readonly zone: Zone;
  /** Temps de simulation écoulé, en secondes. */
  time = 0;
  tick = 0;

  private readonly players = new Map<EntityId, Player>();
  private readonly monsters = new Map<EntityId, Monster>();
  private events: GameEvent[] = [];
  private outbox: Array<{ to: EntityId; msg: PrivateMessage }> = [];
  private announcements: Announcement[] = [];
  private transfers: ZoneTransfer[] = [];
  private readonly rng: () => number;
  private readonly now: () => number;
  private nextMonsterId = 1;
  /** Groupes (fournis par la passerelle, communs à toutes les zones). */
  partyOf: PartyResolver;

  constructor(zone: Zone, options: WorldOptions = {}) {
    this.zone = zone;
    this.rng = options.rng ?? Math.random;
    this.now = options.now ?? Date.now;
    this.partyOf = options.partyOf ?? (() => null);
    if (options.spawnMonsters ?? true) {
      for (const spawn of zone.monsterSpawns) this.addMonster(spawn.type, spawn.pos);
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
    const stats = computeStats(data);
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
      cooldowns: new Map(),
      globalCooldownUntil: 0,
      itemCooldownUntil: 0,
      selfDirty: false,
      inventoryDirty: false,
      storageDirty: false,
      questHunt: null,
    };
    ensureQuests(data, this.now());
    this.players.set(player.id, player);
    return player;
  }

  /** Retire un joueur ; les monstres qu'il avait attribués ou provoqués sont libérés. */
  removePlayer(id: EntityId): Player | undefined {
    const p = this.players.get(id);
    if (!p) return undefined;
    this.syncData(p);
    this.players.delete(id);
    for (const m of this.monsters.values()) {
      if (m.taggedBy === id) m.taggedBy = null;
      if (m.aggroTarget === id) this.resetMonster(m);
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
      returning: false,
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
    };
    this.monsters.set(monster.id, monster);
    return monster;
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
      role: BUILD_ROLE[d.build],
      build: d.build,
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
      wornElsewhere: d.wardrobe.map((item) => ({ item: structuredClone(item), builds: wornByInactive(d, item.uid) })),
      cooldownsUntil,
      globalCooldownUntil: p.globalCooldownUntil > this.time ? toServerTime(p.globalCooldownUntil) : 0,
      itemCooldownUntil: p.itemCooldownUntil > this.time ? toServerTime(p.itemCooldownUntil) : 0,
      buffs: p.buffs.map((b) => ({ skill: b.skill, stat: b.stat, amount: b.amount, until: toServerTime(b.until) })),
      hots: p.hots.map((h) => ({ skill: h.skill, source: h.source, until: toServerTime(h.until) })),
      inCombat,
      hunts: structuredClone(d.hunts),
      quests: d.quests.list.map(toDailyQuest),
      questsResetAt: nextQuestReset(nowMs),
      questsTaken: d.quests.taken,
      questAuto: d.quests.auto,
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
    this.stopQuestAuto(p);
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
    this.stopQuestAuto(p);
    if (!enabled) {
      p.autoTarget = null;
      p.autoPath = null;
    }
    p.selfDirty = true;
  }

  setAutoConfig(playerId: EntityId, cfg: AutoCombatConfig): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.data.autoCombat.config = structuredClone(cfg);
    this.stopQuestAuto(p);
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
    // Rôle et niveau d'abord, pour que le refus reste `not_unlocked` quelle que soit la cible.
    if (!skillUsableBy(skill, p.data.build) || skill.unlockLevel > p.data.level) return "not_unlocked";
    // Lancer une compétence soi-même, c'est reprendre la main.
    this.stopQuestAuto(p);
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

  /** Cible par défaut d'une compétence `enemy` lancée avec `target: null`. */
  private defaultEnemyTarget(p: Player, skill: SkillDef): Monster | null {
    const auto = p.autoTarget ? this.monsters.get(p.autoTarget) : undefined;
    if (this.isAlive(auto)) return auto;
    let best: Monster | null = null;
    let bestDist = Infinity;
    for (const m of this.monsters.values()) {
      if (!this.isAlive(m) || !this.allowedByConfig(p, m)) continue;
      if (!this.freeFor(m, p)) continue;
      const d = distance(p.pos, m.pos);
      if (d <= skill.range && d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    return best;
  }

  /** Change de build (et donc de rôle) : préréglage complet. Refusé en combat. */
  setBuild(playerId: EntityId, build: Build): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_target";
    if (this.isInCombat(p)) return "in_combat";
    if (p.data.build === build) return "ok";
    switchBuild(p.data, build);
    // Les renforts, les soins sur la durée et la cible venaient de l'ancien build.
    p.buffs = [];
    p.hots = [];
    p.autoTarget = null;
    p.autoPath = null;
    this.refreshStats(p);
    p.inventoryDirty = true;
    return "ok";
  }

  equipItem(playerId: EntityId, uid: string): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    const result = equip(p.data, uid);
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
  useItem(playerId: EntityId, uid: string): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    const item = p.data.inventory.find((i) => i.uid === uid);
    const def = item ? ITEMS_BY_ID.get(item.def) : undefined;
    if (!item || def?.kind !== "consumable") return "invalid_item";
    if (def.minLevel > p.data.level) return "not_unlocked";
    if (this.time < p.itemCooldownUntil) return "cooldown";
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
    const cost = offer.price * quantity;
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
      const def = equipmentDef(r.item)!;
      const a = p?.stats.attributes;
      const chance = craftBaseChance(def, p?.data.level ?? 1, a?.dex ?? 1, a?.luk ?? 1);
      return {
        id: r.id,
        item: createItem(r.item, { slotted: r.slotted, uid: `recipe:${r.id}` }),
        materials: r.materials.map((m) => ({ item: m.item, name: ITEMS_BY_ID.get(m.item)?.name ?? m.item, quantity: m.quantity })),
        currency: r.currency,
        minLevel: r.minLevel,
        slotted: r.slotted,
        baseChance: Math.round(chance),
      };
    });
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

  /** Fabrication : composants (+ éclats d'étoile) et monnaie consommés ; réussite = objet et un affixe offert. */
  craft(playerId: EntityId, recipeId: string, stars: number, element?: Element): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    const recipe = RECIPES_BY_ID.get(recipeId);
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
    const chance = rollCraftChance(def, p.data.level, a.dex, a.luk, stars, !!element, this.rng);
    if (this.rng() * 100 >= chance) {
      this.outbox.push({ to: p.id, msg: { t: "craft_result", recipe: recipe.id, success: false, chance } });
      return "ok";
    }
    const base = createItem(def.id, { slotted: recipe.slotted });
    const state = equipState(base);
    if (stars > 0 || element) {
      if (stars > 0) state.stars = stars;
      if (element) state.element = element;
      state.crafter = p.name;
    }
    state.affixes = forgeAffixes(def, [], a.dex, a.luk, this.rng);
    const item = rebuild(base, state);
    addItems(p.data, [item]);
    this.outbox.push({ to: p.id, msg: { t: "craft_result", recipe: recipe.id, success: true, chance, item } });
    return "ok";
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
    if (rollRefine(def, state.refine, this.rng) === "break") {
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
    return "ok";
  }

  /** « Forger un affixe » : en ajoute un, ou re-tire les trois. */
  forgeAffix(playerId: EntityId, uid: string): SkillResult {
    const p = this.players.get(playerId);
    if (!p) return "invalid_item";
    if (p.respawnAt !== null) return "dead";
    const owned = findOwnedItem(p.data, uid);
    const def = owned ? equipmentDef(owned.item.def) : undefined;
    if (!owned || !def || !owned.item.equip) return "invalid_item";
    const { currency, materials } = owned.item.equip.affixCost;
    const cost = this.hasCost(p, materials, currency);
    if (cost !== "ok") return cost;
    this.payCost(p, materials, currency);
    const state = equipState(owned.item);
    const a = p.stats.attributes;
    state.affixes = forgeAffixes(def, state.affixes, a.dex, a.luk, this.rng);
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
    const currency = salvageValue(item, quantity);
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
      this.stopQuestAuto(p);
      return "ok";
    }
    if (p.respawnAt !== null) return "dead";
    if (ensureQuests(p.data, this.now())) p.selfDirty = true;
    if (!p.data.quests.taken) return "quests_not_taken";
    if (!currentQuest(p.data)) return "quest_not_done";
    this.startQuestAuto(p);
    return "ok";
  }

  private startQuestAuto(p: Player): void {
    p.data.quests.auto = true;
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
    this.outbox.push({ to: p.id, msg: { t: "quest_reward", quest: q.id, currency: reward.currency, xp: reward.xp, items: received } });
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
      const gate = p.respawnAt === null ? gateAt(this.zone, p.pos) : undefined;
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
        role: BUILD_ROLE[p.data.build],
        build: p.data.build,
        ...(p.casting ? { casting: { skill: p.casting.skill.id, until: toServerTime(p.casting.until) } } : {}),
        ...(p.sitting ? { sitting: true as const } : {}),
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
        ...(m.returning ? { evading: true } : {}),
        ...(m.hidden ? { hidden: true as const } : {}),
        ...(m.debuffs.length > 0
          ? { debuffs: m.debuffs.map((d) => ({ skill: d.skill, stat: d.stat, pct: d.pct, until: toServerTime(d.until) })) }
          : {}),
      });
    }
    return out;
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
      if (moving && p.respawnAt === null) {
        p.pos = stepMovement(this.zone.info, p.pos, move.dir);
        p.facing = Math.atan2(move.dir.y, move.dir.x);
        manualMoved = true;
        // Se déplacer annule l'incantation et relève le joueur.
        this.cancelCast(p);
        this.standUp(p);
      }
      if (moving) {
        this.stopQuestAuto(p);
        p.manualUntilTick = this.tick + config.player.autoResumeTicks;
        p.moveToPath = null;
        p.autoPath = null;
      } else {
        // Arrêt explicite : l'auto-combat reprend aussitôt.
        p.manualUntilTick = this.tick;
      }
    }

    if (p.respawnAt !== null) {
      if (this.time >= p.respawnAt) this.respawnPlayer(p);
      return;
    }

    // Renforts expirés.
    const before = p.buffs.length;
    p.buffs = p.buffs.filter((b) => b.until > this.time);
    if (p.buffs.length !== before) this.refreshStats(p);
    this.tickHots(p);

    // Régénération naturelle de Ragnarok : toutes les 6 s debout, 3 s assis, même en combat.
    const maxHp = this.maxHpOf(p);
    if (this.time >= p.nextRegenAt) {
      if (p.hp < maxHp) {
        const regen = Math.floor((regenAmount(p.stats.attributes.vit, maxHp) * (100 + p.souls.hpRegenPct)) / 100);
        p.hp = Math.min(maxHp, p.hp + Math.max(1, regen));
      }
      p.nextRegenAt = this.time + (p.sitting ? REGEN.sittingIntervalMs : REGEN.intervalMs) / 1000;
    }
    if (p.hp > maxHp) p.hp = maxHp;

    this.autoPotion(p, maxHp);

    // Incantation : rien d'autre tant qu'elle dure ; à son terme, la compétence part.
    if (p.casting) {
      if (this.time >= p.casting.until) this.finishCast(p);
      return;
    }

    if (manualMoved) return;
    if (p.moveToPath) {
      this.standUp(p);
      this.followPath(p, p.moveToPath, PLAYER_SPEED, dt);
      if (p.moveToPath.length === 0) p.moveToPath = null;
      return;
    }
    if (p.data.quests.auto && this.tick >= p.manualUntilTick) {
      this.questAutoAct(p, dt);
      return;
    }
    if (p.data.autoCombat.enabled && this.tick >= p.manualUntilTick) this.autoAct(p, dt);
  }

  /** Coupe l'automatisation des quêtes (action active du joueur). */
  stopQuestAuto(p: Player): void {
    if (!p.data.quests.auto) return;
    p.data.quests.auto = false;
    p.questHunt = null;
    p.autoTarget = null;
    p.autoPath = null;
    p.selfDirty = true;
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
      this.stopQuestAuto(p);
      return;
    }
    const done = q.kills >= questTarget(q.monsterType, q.level);
    const goalZone = done ? QUEST_GIVER_ZONE : monsterZone(q.monsterType);
    if (!goalZone) {
      this.stopQuestAuto(p);
      return;
    }
    if (goalZone !== this.zone.info.id) {
      p.questHunt = null;
      const gateId = gateToward(this.zone.info.id, goalZone);
      const gate = this.zone.gates.find((g) => g.id === gateId);
      if (!gate) {
        this.stopQuestAuto(p);
        return;
      }
      this.walkTo(p, gate.center, dt);
      return;
    }
    if (done) {
      p.questHunt = null;
      const giver = this.zone.npcs.find((n) => n.role === "quests");
      if (!giver) {
        this.stopQuestAuto(p);
        return;
      }
      if (distance(p.pos, giver.pos) <= NPC.range - 0.5) {
        p.autoPath = null;
        const result = this.claimQuest(p.id, q.id);
        // Sac plein ou autre refus : on rend la main plutôt que de boucler.
        if (result !== "ok") {
          this.outbox.push({ to: p.id, msg: { t: "rejected", action: "quest_claim", reason: result } });
          this.stopQuestAuto(p);
        } else if (!currentQuest(p.data)) {
          this.stopQuestAuto(p);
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
    this.followPath(p, p.autoPath, PLAYER_SPEED, dt);
  }

  /**
   * Potion automatique : sous `potionBelowPct` des PV, si l'auto-combat est actif et la
   * recharge prête, boit la potion la plus forte que le joueur possède et peut utiliser.
   * Seulement quand un monstre s'en prend à lui : hors de danger, la régénération est gratuite.
   * Elle agit aussi pendant un déplacement manuel (elle ne déplace pas le joueur).
   */
  private autoPotion(p: Player, maxHp: number): void {
    const auto = p.data.autoCombat;
    const pct = auto.config.potionBelowPct;
    if ((!auto.enabled && !p.data.quests.auto) || pct === null || this.time < p.itemCooldownUntil) return;
    if ((p.hp / maxHp) * 100 >= pct) return;
    if (![...this.monsters.values()].some((m) => m.respawnAt === null && m.aggroTarget === p.id)) return;
    let best: { uid: string; def: ConsumableDef } | null = null;
    for (const item of p.data.inventory) {
      const def = ITEMS_BY_ID.get(item.def);
      if (def?.kind !== "consumable" || def.minLevel > p.data.level) continue;
      if (!best || def.heal > best.def.heal) best = { uid: item.uid, def };
    }
    if (best) this.drinkPotion(p, best.uid, best.def);
  }

  private drinkPotion(p: Player, uid: string, def: ConsumableDef): void {
    const maxHp = this.maxHpOf(p);
    const amount = Math.min(def.heal, Math.max(0, Math.floor(maxHp - p.hp)));
    p.hp = Math.min(maxHp, p.hp + amount);
    p.itemCooldownUntil = this.time + POTION_COOLDOWN_MS / 1000;
    consumeOne(p.data, uid);
    p.selfDirty = true;
    p.inventoryDirty = true;
    this.events.push({ t: "event", kind: "heal", target: p.id, source: p.id, amount, item: def.id });
  }

  private respawnPlayer(p: Player): void {
    p.respawnAt = null;
    p.hp = this.maxHpOf(p);
    p.pos = { ...this.zone.playerSpawn };
    p.moveToPath = null;
    p.autoTarget = null;
    p.autoPath = null;
    this.events.push({ t: "event", kind: "respawn", target: p.id });
  }

  private killPlayer(p: Player, source: EntityId): void {
    p.hp = 0;
    p.respawnAt = this.time + config.player.respawnDelay;
    p.buffs = [];
    p.hots = [];
    p.casting = null;
    p.sitting = false;
    this.refreshStats(p);
    p.moveToPath = null;
    p.autoPath = null;
    p.autoTarget = null;
    p.selfDirty = true;
    this.events.push({ t: "event", kind: "death", target: p.id, source });
    for (const m of this.monsters.values()) {
      if (m.aggroTarget === p.id) this.resetMonster(m);
    }
  }

  /** Recalcule les stats (équipement, attributs, renforts en cours). */
  private refreshStats(p: Player): void {
    const buffs: StatBonus = {};
    for (const b of p.buffs) addBonus(buffs, { [b.stat]: b.amount });
    p.stats = computeStats(p.data, buffs);
    p.souls = wornSoulEffects(wornItems(p.data));
    const maxHp = this.maxHpOf(p);
    if (p.hp > maxHp) p.hp = maxHp;
    p.selfDirty = true;
  }

  /** Compétences utilisables par l'auto-combat, dans l'ordre configuré. */
  autoSkillOrder(p: Player): SkillDef[] {
    const usable = (ids: SkillId[]) =>
      ids
        .map((id) => SKILLS_BY_ID.get(id))
        .filter((s): s is SkillDef => !!s && skillUsableBy(s, p.data.build) && s.unlockLevel <= p.data.level);
    const configured = usable(p.data.autoCombat.config.skillOrder);
    // Ordre vide ou sans compétence du rôle actif : ordre par défaut du rôle.
    return configured.length > 0 ? configured : usable(defaultSkillOrder(p.data.build));
  }

  // -------------------------------------------------------------------------
  // Compétences
  // -------------------------------------------------------------------------

  private skillReady(p: Player, skill: SkillDef): boolean {
    return this.time >= p.globalCooldownUntil && this.time >= (p.cooldowns.get(skill.id) ?? 0);
  }

  /**
   * Lance une compétence après toutes les vérifications. Commun au manuel et à l'automatique.
   * Avec une incantation, l'effet part à la fin (`finishCast`) ; sinon tout de suite.
   */
  private castSkill(p: Player, skill: SkillDef, target: Player | Monster | null): SkillResult {
    if (p.respawnAt !== null) return "dead";
    if (!skillUsableBy(skill, p.data.build) || skill.unlockLevel > p.data.level) return "not_unlocked";
    if (p.casting || !this.skillReady(p, skill)) return "cooldown";

    let resolved: Player | Monster;
    if (skill.target === "self") {
      resolved = p;
    } else if (skill.target === "ally") {
      const ally = target ?? p;
      if (ally.kind !== "player" || ally.respawnAt !== null) return "invalid_target";
      resolved = ally;
    } else {
      // Un monstre qui rentre chez lui (poursuite abandonnée) ne peut pas être frappé.
      // Un monstre camouflé non plus.
      if (!target || target.kind !== "monster" || target.respawnAt !== null || target.returning || target.hidden) return "invalid_target";
      resolved = target;
    }
    if (resolved !== p && distance(p.pos, resolved.pos) > skill.range) return "out_of_range";

    this.standUp(p);
    if (resolved !== p) p.facing = Math.atan2(resolved.pos.y - p.pos.y, resolved.pos.x - p.pos.x);
    // Monstres sensibles aux sorts : alertés dès qu'une compétence (hors attaque normale) est lancée.
    if (!skill.basic) this.alertCastSensors(p);
    const castMs = Math.round((skill.castMs * p.stats.derived.castPct) / 100);
    if (castMs > 0) {
      p.casting = { skill, target: resolved, until: this.time + castMs / 1000 };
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
    this.applySkill(p, skill, resolved);
    return "ok";
  }

  /** Fin d'incantation : la compétence part si la cible est encore valable, sinon elle est perdue sans recharge. */
  private finishCast(p: Player): void {
    const c = p.casting;
    p.casting = null;
    p.selfDirty = true;
    if (!c) return;
    const t = c.target;
    const valid = t.kind === "player" ? t.respawnAt === null : t.respawnAt === null && !t.returning && t.hp > 0;
    if (valid) this.applySkill(p, c.skill, t);
  }

  /** Annule l'incantation en cours (déplacement). */
  private cancelCast(p: Player): void {
    if (!p.casting) return;
    p.casting = null;
    p.selfDirty = true;
  }

  /** Attaquant physique : un joueur, d'après ses stats. */
  private playerAttacker(p: Player): PhysicalAttacker {
    const d = p.stats.derived;
    // Sur-raffinage (Ragnarok) : 0 à `overBonusMax` d'ATK d'arme en plus par niveau au-delà du sûr, à chaque coup.
    const w = weaponRefineInfo(p.data);
    let over = 0;
    for (let i = 0; i < w.overLevels; i++) over += roll(this.rng, 0, w.overMax);
    return {
      kind: "player",
      atk: d.atk,
      weaponAtk: d.weaponAtk + (d.weaponAtk > 0 ? over : 0),
      weaponLevel: w.level,
      ranged: p.stats.weapon === "bow",
      dex: p.stats.attributes.dex,
      hit: d.hit,
      crit: d.crit,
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
    };
  }

  /** Défenseur : un monstre, affaiblissement de défense compris. */
  private monsterDefender(m: Monster): Defender {
    const st = monsterStats(m.type);
    const keep = 1 - this.monsterDebuffPct(m, "defense") / 100;
    return {
      kind: "monster",
      def: Math.floor(st.def * keep),
      defSoft: Math.floor(st.defSoft * keep),
      mdef: st.mdef,
      mdefSoft: st.mdefSoft,
      // Accélération : l'AGI en plus donne autant de FLEE.
      flee: st.flee + (this.time < m.hasteUntil ? m.hasteAgi : 0),
      perfectDodge: 0,
      attributes: keep < 1 ? { ...st.attributes, vit: Math.floor(st.attributes.vit * keep) } : st.attributes,
    };
  }

  /**
   * Modificateur d'une frappe de joueur sur ce monstre, en % (0 ou moins : aucun dégât) : élément (celui de
   * l'arme forgée pour une frappe physique, neutre sinon jusqu'aux métiers, contrat 2.10), puis âmes portées
   * (+ % contre la race et l'élément du monstre, multipliés entre eux comme les cartes de Ragnarok).
   */
  private elementPctOn(m: Monster, p?: Player, physical = false): number {
    const attack = (physical && p?.data.equipment.weapon?.equip?.weapon?.element) || "neutral";
    const pct = elementModifier(attack, m.type.element, m.type.elementLevel);
    if (!p || pct <= 0) return pct;
    const race = 100 + (p.souls.damageVsRace[m.type.race] ?? 0);
    const element = 100 + (p.souls.damageVsElement[m.type.element] ?? 0);
    return Math.floor((((pct * race) / 100) * element) / 100);
  }

  /** Modificateur de taille d'une frappe physique de joueur (type d'arme contre taille du monstre), en %. */
  private sizePctOn(m: Monster, p: Player): number {
    return SIZE_MODIFIER[p.stats.weapon ?? "fist"][m.type.size];
  }

  /** Garde de monstre active : bloque une part des frappes physiques (comptées comme ratées). */
  private guardBlocks(m: Monster): boolean {
    return this.time < m.guardUntil && this.rng() * 100 < m.guardBlockPct;
  }

  /** Effet d'une compétence (après l'incantation éventuelle). */
  private applySkill(p: Player, skill: SkillDef, resolved: Player | Monster): void {
    // Attaque normale : recharge = délai d'ASPD, sans recharge globale.
    if (skill.basic) {
      p.cooldowns.set(skill.id, this.time + p.stats.derived.attackDelayMs / 1000);
    } else {
      p.cooldowns.set(skill.id, this.time + skill.cooldownMs / 1000);
      p.globalCooldownUntil = this.time + GLOBAL_COOLDOWN_MS / 1000;
    }
    p.selfDirty = true;
    if (resolved !== p) p.facing = Math.atan2(resolved.pos.y - p.pos.y, resolved.pos.x - p.pos.x);
    this.events.push({ t: "event", kind: "skill", source: p.id, target: resolved.id, skill: skill.id });

    // Destinataires : monstres touchés (compétence offensive) et joueurs touchés (soins, renforts).
    const center = skill.area?.center === "self" ? p.pos : resolved.pos;
    let monsters: Monster[] = [];
    let allies: Player[] = [p];
    if (skill.target === "enemy") {
      monsters = skill.area ? this.monstersAround(p, center, skill.area.radius, resolved as Monster) : [resolved as Monster];
    } else {
      allies = skill.area ? this.playersAround(center, skill.area.radius) : [resolved as Player];
    }

    const d = p.stats.derived;
    const alive = (m: Monster) => m.respawnAt === null && m.hp > 0;
    const ticksOf = (durationMs: number) => Math.max(1, Math.round(durationMs / EFFECT_TICK_MS));
    const heal = (factor: number) => healAmount(p.data.level, p.stats.attributes.int, factor);

    for (const effect of skill.effects) {
      switch (effect.kind) {
        case "damage": {
          let dealt = 0;
          const type = this.damageType(p, effect.type);
          for (const m of monsters) {
            if (!alive(m)) continue;
            if (type === "magic") {
              const amount = magicAttack(d, this.monsterDefender(m), { ratioPct: effect.pct, multiplierPct: this.elementPctOn(m, p) }, this.rng);
              dealt += this.damageMonster(m, p, amount, skill.id);
              continue;
            }
            const out = this.guardBlocks(m)
              ? ({ result: "miss", perfect: false } as const)
              : physicalAttack(
                  this.playerAttacker(p),
                  this.monsterDefender(m),
                  { ratioPct: effect.pct, basic: !!skill.basic, sizePct: this.sizePctOn(m, p), multiplierPct: this.elementPctOn(m, p, true) },
                  this.rng,
                );
            if (out.result === "miss") {
              this.engage(m, p);
              this.events.push({ t: "event", kind: "miss", target: m.id, source: p.id, skill: skill.id });
            } else {
              dealt += this.damageMonster(m, p, out.amount, skill.id, out.crit);
            }
          }
          if (effect.lifesteal && dealt > 0) {
            const amount = Math.round((dealt * effect.lifesteal.pct) / 100);
            const healed = effect.lifesteal.radius ? this.playersAround(p.pos, effect.lifesteal.radius) : [p];
            for (const a of healed) this.healPlayer(a, amount, p.id, skill.id);
          }
          break;
        }
        case "dot": {
          const ticks = ticksOf(effect.durationMs);
          // Total avant défense : ATK de statut + ATK d'arme moyenne, ou MATK moyenne, × ratio.
          const type = this.damageType(p, effect.type);
          const base = type === "magic" ? (d.matkMin + d.matkMax) / 2 : d.atk + d.weaponAtk * 0.9;
          const perTick = (base * effect.pct) / 100 / ticks;
          for (const m of monsters) {
            if (!alive(m)) continue;
            // Le lanceur l'engage comme une frappe (attribution, riposte).
            this.engage(m, p);
            m.dots = m.dots.filter((x) => !(x.skill === skill.id && x.source === p.id));
            m.dots.push({
              skill: skill.id,
              source: p.id,
              type,
              perTick,
              ticksLeft: ticks,
              nextTickAt: this.time + EFFECT_TICK_MS / 1000,
            });
          }
          break;
        }
        case "debuff":
          for (const m of monsters) {
            if (!alive(m)) continue;
            m.debuffs = m.debuffs.filter((x) => x.skill !== skill.id);
            m.debuffs.push({ skill: skill.id, stat: effect.stat, pct: effect.pct, until: this.time + effect.durationMs / 1000 });
          }
          break;
        case "heal": {
          const amount = heal(effect.factor);
          for (const a of allies) this.healPlayer(a, amount, p.id, skill.id, true);
          break;
        }
        case "hot": {
          const ticks = ticksOf(effect.durationMs);
          const perTick = heal(effect.factor) / ticks;
          for (const a of allies) {
            if (a.respawnAt !== null) continue;
            a.hots = a.hots.filter((h) => h.skill !== skill.id);
            a.hots.push({
              skill: skill.id,
              source: p.id,
              perTick,
              ticksLeft: ticks,
              nextTickAt: this.time + EFFECT_TICK_MS / 1000,
              until: this.time + effect.durationMs / 1000,
            });
            a.selfDirty = true;
          }
          break;
        }
        case "buff": {
          for (const a of allies) {
            if (a.respawnAt !== null) continue;
            a.buffs = a.buffs.filter((b) => !(b.skill === skill.id && b.stat === effect.stat));
            a.buffs.push({ skill: skill.id, stat: effect.stat, amount: effect.amount, until: this.time + effect.durationMs / 1000 });
            this.refreshStats(a);
          }
          break;
        }
      }
    }
  }

  /** Type de dégâts effectif : `auto` = magique si la MATK moyenne dépasse l'ATK (statut + arme). */
  private damageType(p: Player, type: DamageType): "physical" | "magic" {
    if (type !== "auto") return type;
    const d = p.stats.derived;
    return (d.matkMin + d.matkMax) / 2 > d.atk + d.weaponAtk ? "magic" : "physical";
  }

  /** Le joueur engage le monstre (attribution s'il est libre, riposte). */
  private engage(m: Monster, p: Player): void {
    if (m.taggedBy === null) m.taggedBy = p.id;
    // Ragnarok : un monstre qui « change de cible » suit son dernier agresseur, les autres gardent le premier.
    if (m.aggroTarget === null || m.type.ai.changeTarget || !this.players.has(m.aggroTarget)) m.aggroTarget = p.id;
    m.returning = false;
    p.lastAttackAt = this.time;
    this.callAssist(m, p);
  }

  /**
   * Monstres touchés par une zone : vivants, qui ne rentrent pas, libres pour le lanceur (non
   * attribués, ou à lui ou à son groupe), à `radius` tuiles au plus de `center`. La cible visée
   * est toujours comprise.
   */
  private monstersAround(p: Player, center: Vec2, radius: number, main: Monster): Monster[] {
    const out: Monster[] = [main];
    for (const m of this.monsters.values()) {
      if (m === main || m.respawnAt !== null || m.returning || m.hidden || m.hp <= 0) continue;
      if (!this.freeFor(m, p) || distance(center, m.pos) > radius) continue;
      out.push(m);
    }
    return out;
  }

  /** Joueurs vivants de la zone à `radius` tuiles au plus de `center`. */
  private playersAround(center: Vec2, radius: number): Player[] {
    return [...this.players.values()].filter((a) => a.respawnAt === null && distance(center, a.pos) <= radius);
  }

  /** Soigne un joueur, sans dépasser ses PV max. `always` : annonce même un soin nul (soin direct). */
  private healPlayer(a: Player, amount: number, source: EntityId, skill: SkillId, always = false): void {
    if (a.respawnAt !== null) return;
    const max = this.maxHpOf(a);
    const healed = Math.max(0, Math.min(amount, Math.floor(max - a.hp)));
    if (healed === 0 && !always) return;
    a.hp = Math.min(max, a.hp + healed);
    this.events.push({ t: "event", kind: "heal", target: a.id, source, amount: healed, skill });
  }

  /** Affaiblissement le plus fort d'une stat du monstre, en %. */
  private monsterDebuffPct(m: Monster, stat: "attack" | "defense"): number {
    let pct = 0;
    for (const d of m.debuffs) if (d.stat === stat) pct = Math.max(pct, d.pct);
    return pct;
  }

  /** Soins sur la durée d'un joueur : un intervalle écoulé = un soin. */
  private tickHots(p: Player): void {
    if (p.hots.length === 0) return;
    for (const h of p.hots) {
      while (h.ticksLeft > 0 && this.time >= h.nextTickAt) {
        h.ticksLeft--;
        h.nextTickAt += EFFECT_TICK_MS / 1000;
        this.healPlayer(p, Math.round(h.perTick), h.source, h.skill);
      }
    }
    const before = p.hots.length;
    p.hots = p.hots.filter((h) => h.ticksLeft > 0);
    if (p.hots.length !== before) p.selfDirty = true;
  }

  /** Affaiblissements et dégâts sur la durée d'un monstre vivant. */
  private tickMonsterEffects(m: Monster): void {
    if (m.debuffs.length > 0) m.debuffs = m.debuffs.filter((d) => d.until > this.time);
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
        const perTick = (d.perTick * this.elementPctOn(m)) / 100;
        const raw =
          d.type === "magic"
            ? Math.floor((perTick * (100 - def.mdef)) / 100) - def.mdefSoft
            : Math.floor((perTick * (100 - def.def)) / 100) - softDef(def, this.rng);
        this.damageMonster(m, source, perTick <= 0 ? 0 : Math.max(1, raw), d.skill);
      }
    }
    m.dots = m.dots.filter((d) => d.ticksLeft > 0);
  }

  /** Inflige des dégâts ; renvoie les dégâts réellement infligés. */
  private damageMonster(m: Monster, attacker: Player, amount: number, skill: SkillId, crit = false): number {
    // Attribution au premier qui frappe ; les autres peuvent frapper sans rien gagner.
    this.engage(m, attacker);
    const dealt = Math.min(amount, m.hp);
    m.hp -= dealt;
    this.events.push({ t: "event", kind: "damage", target: m.id, source: attacker.id, amount: dealt, skill, ...(crit ? { crit: true as const } : {}) });
    if (m.hp <= 0) this.killMonster(m, attacker.id);
    return dealt;
  }

  private killMonster(m: Monster, source: EntityId): void {
    this.clearMonsterState(m);
    m.hp = 0;
    m.debuffs = [];
    m.dots = [];
    m.respawnAt = this.time + m.type.respawnDelay;
    m.aggroTarget = null;
    m.path = null;
    this.events.push({ t: "event", kind: "death", target: m.id, source });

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
    for (const p of sharers) {
      this.grantXp(p, Math.round(share * xpFactor(p.data.level, m.type.level)));
      this.advanceHunt(p, m.type.id);
      // Quêtes journalières : celles du jour (données au besoin si minuit est passé).
      if (ensureQuests(p.data, this.now())) p.selfDirty = true;
      if (advanceQuests(p.data, m.type.id)) p.selfDirty = true;
    }
    // Butin : chaque objet va à un membre proche tiré au sort.
    const byRecipient = new Map<Player, ItemInstance[]>();
    for (const item of this.rollLoot(m.type.id)) {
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
    const levels = addXp(p.data, amount);
    p.selfDirty = true;
    if (levels.length === 0) return;
    this.refreshStats(p);
    p.hp = this.maxHpOf(p);
    for (const level of levels) this.events.push({ t: "event", kind: "level_up", target: p.id, level });
  }

  /** Tire le butin d'un type de monstre. */
  rollLoot(type: MonsterTypeId): ItemInstance[] {
    const out: ItemInstance[] = [];
    for (const entry of LOOT_TABLES[type] ?? []) {
      if (this.rng() >= entry.chance) continue;
      if (entry.slottedFromZone !== undefined) {
        const pool = slottedEquipmentOfZone(entry.slottedFromZone);
        const def = pool[Math.floor(this.rng() * pool.length)];
        if (def) out.push(createItem(def.id, { slotted: true }));
        continue;
      }
      if (!entry.item) continue;
      const min = entry.min ?? 1;
      const max = entry.max ?? min;
      const quantity = min + Math.floor(this.rng() * (max - min + 1));
      out.push(createItem(entry.item, { quantity, slotted: entry.slotted ?? false }));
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

  /** Vivant et attaquable (pas en train de rentrer à son point d'apparition). */
  private isAlive(m: Monster | undefined): m is Monster {
    return !!m && m.respawnAt === null && !m.returning && !m.hidden;
  }

  /**
   * Choix de la cible : le focus d'abord ; sinon la cible en cours si elle reste valable ;
   * sinon un monstre qui attaque le joueur ; sinon le monstre autorisé le plus proche
   * qui n'est pas attribué à un autre joueur et n'est pas jugé inaccessible.
   */
  chooseTarget(p: Player): Monster | null {
    const focus = p.focus ? this.monsters.get(p.focus) : undefined;
    if (this.isAlive(focus)) return focus;

    const free = (m: Monster) => this.freeFor(m, p);
    const reachable = (m: Monster) => (p.unreachable.get(m.id) ?? 0) <= this.time;

    const current = p.autoTarget ? this.monsters.get(p.autoTarget) : undefined;
    if (this.isAlive(current) && free(current) && reachable(current) && (this.allowedByConfig(p, current) || current.aggroTarget === p.id)) {
      return current;
    }

    let best: Monster | null = null;
    let bestDist = Infinity;
    for (const m of this.monsters.values()) {
      if (!this.isAlive(m) || m.aggroTarget !== p.id) continue;
      const d = distance(p.pos, m.pos);
      if (d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    if (best) return best;

    const candidates = [...this.monsters.values()]
      .filter((m) => this.isAlive(m) && free(m) && reachable(m) && this.allowedByConfig(p, m))
      .map((m) => ({ m, d: distance(p.pos, m.pos) }))
      .sort((a, b) => a.d - b.d);
    // Vérifie l'accès au plus proche ; un monstre inaccessible est écarté quelques secondes.
    for (const { m } of candidates.slice(0, 3)) {
      if (findPath(this.zone.info, p.pos, m.pos)) return m;
      p.unreachable.set(m.id, this.time + config.auto.unreachableCooldown);
    }
    return null;
  }

  /** Allié (soi compris) le plus blessé à portée, sous le seuil de soin automatique. */
  private woundedAlly(p: Player, range: number, skip: (a: Player) => boolean = () => false): Player | null {
    let best: Player | null = null;
    let bestRatio: number = config.auto.healBelow;
    for (const ally of this.players.values()) {
      if (ally.respawnAt !== null || skip(ally)) continue;
      if (ally !== p && distance(p.pos, ally.pos) > range) continue;
      const ratio = ally.hp / this.maxHpOf(ally);
      if (ratio < bestRatio) {
        best = ally;
        bestRatio = ratio;
      }
    }
    return best;
  }

  private autoAct(p: Player, dt: number): void {
    const order = this.autoSkillOrder(p);
    if (order.length === 0) return;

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

    const target = p.resting && !engaged ? null : this.chooseTarget(p);
    if (target?.id !== p.autoTarget) {
      p.autoTarget = target?.id ?? null;
      p.autoPath = null;
    }
    const inCombat = !!target && (target.aggroTarget === p.id || (target.taggedBy !== null && this.freeFor(target, p)));

    // Première compétence disponible de l'ordre, dans les conditions où elle a un sens.
    for (const skill of order) {
      if (!this.skillReady(p, skill)) continue;
      const kinds = skill.effects.map((e) => e.kind);
      if (skill.target === "enemy") {
        if (target && distance(p.pos, target.pos) <= skill.range) {
          this.castSkill(p, skill, target);
          return;
        }
      } else if (kinds.includes("heal") || (kinds.includes("hot") && !kinds.includes("buff"))) {
        // Soin : sur soi sous le seuil, sinon sur l'allié le plus blessé à portée (ou dans la zone autour de soi).
        const hasHot = (a: Player) => kinds.includes("hot") && a.hots.some((h) => h.skill === skill.id);
        let ally: Player | null;
        if (skill.target === "self" && !skill.area) {
          ally = p.hp / this.maxHpOf(p) < config.auto.healBelow && !hasHot(p) ? p : null;
        } else if (skill.target === "self") {
          ally = this.woundedAlly(p, skill.area!.radius, hasHot) ? p : null;
        } else {
          ally = this.woundedAlly(p, skill.range, hasHot);
        }
        if (ally) {
          this.castSkill(p, skill, ally);
          return;
        }
      } else if (inCombat && !p.buffs.some((b) => b.skill === skill.id)) {
        // Renfort : en combat, s'il n'est pas déjà actif sur soi.
        this.castSkill(p, skill, p);
        return;
      }
    }

    // Aucune compétence lancée : s'approcher de la cible jusqu'à la plus courte portée des
    // compétences offensives de l'ordre (une Valkyrie va au contact même avec un sort à distance).
    if (!target) return;
    const offensive = order.filter((s) => s.target === "enemy");
    if (offensive.length === 0) return;
    const reach = Math.min(...offensive.map((s) => s.range));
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
    this.followPath(p, p.autoPath, PLAYER_SPEED, dt, () => distance(p.pos, target.pos) <= engage);
  }

  /**
   * Fait avancer une entité le long d'un chemin, à `speed` tuiles/s pendant `dt`.
   * Les points atteints sont retirés du chemin. `stop` interrompt l'avance.
   */
  private followPath(
    e: { pos: Vec2; facing: number },
    path: Vec2[],
    speed: number,
    dt: number,
    stop?: () => boolean,
    radius?: number,
  ): void {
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

  /** Le monstre abandonne : PV rendus, attribution levée, retour au point d'apparition. */
  private resetMonster(m: Monster): void {
    this.clearMonsterState(m);
    m.debuffs = [];
    m.dots = [];
    m.aggroTarget = null;
    m.taggedBy = null;
    m.hp = m.maxHp;
    m.returning = true;
    m.path = null;
  }

  private respawnMonster(m: Monster): void {
    this.clearMonsterState(m);
    m.hp = m.maxHp;
    m.pos = { ...m.spawn };
    m.respawnAt = null;
    m.aggroTarget = null;
    m.taggedBy = null;
    m.returning = false;
    m.path = null;
    m.nextAttackAt = this.time;
    this.events.push({ t: "event", kind: "respawn", target: m.id });
  }

  /** Vitesse de déplacement, accélération comprise (tuiles/s). */
  private monsterSpeed(m: Monster): number {
    return this.time < m.hasteUntil ? m.type.speed * (1 + m.hasteSpeedPct / 100) : m.type.speed;
  }

  /** Oublie camouflage, garde, accélération et incantation (abandon, mort, réapparition). */
  private clearMonsterState(m: Monster): void {
    m.hidden = false;
    m.guardUntil = 0;
    m.hasteUntil = 0;
    m.casting = null;
  }

  /** Joueur vivant le plus proche à `range` tuiles au plus de `pos`. */
  private nearestPlayer(pos: Vec2, range: number): Player | null {
    let best: Player | null = null;
    let bestDist = range;
    for (const p of this.players.values()) {
      if (p.respawnAt !== null) continue;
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
      if (o.respawnAt !== null || o.returning || o.aggroTarget !== null) continue;
      if (distance(o.pos, m.pos) > o.type.viewRange) continue;
      o.aggroTarget = attacker.id;
    }
  }

  /** Sensibles aux incantations : un monstre au repos se jette sur le joueur qui lance une compétence près de lui. */
  private alertCastSensors(p: Player): void {
    for (const m of this.monsters.values()) {
      if (!m.type.ai.castSensor || m.respawnAt !== null || m.returning || m.aggroTarget !== null) continue;
      if (distance(m.pos, p.pos) <= m.type.viewRange) m.aggroTarget = p.id;
    }
  }

  private updateMonster(m: Monster, dt: number): void {
    const radius = config.monster.radius;
    this.tickMonsterEffects(m);
    if (m.respawnAt !== null) return;

    // Incantation d'une compétence en cours : le monstre attend, puis la déclenche.
    if (m.casting) {
      if (this.time < m.casting.until) return;
      const { skill, target } = m.casting;
      m.casting = null;
      this.applyMonsterSkill(m, skill, target ? (this.players.get(target) ?? null) : null);
      return;
    }

    // Agressif : prend pour cible le joueur vivant le plus proche à portée de vue.
    if (m.aggroTarget === null && !m.returning && m.type.ai.aggressive) {
      const prey = this.nearestPlayer(m.pos, m.type.viewRange);
      if (prey) m.aggroTarget = prey.id;
    }

    // Combat : poursuivre et frapper la cible, sans la perdre de vue ni trop s'éloigner.
    if (m.aggroTarget !== null) {
      const target = this.players.get(m.aggroTarget);
      const lost =
        !target ||
        target.respawnAt !== null ||
        distance(m.pos, target.pos) > m.type.chaseRange ||
        distance(m.pos, m.spawn) > config.monster.leashDistance;
      if (lost) {
        this.resetMonster(m);
      } else {
        const d = distance(m.pos, target.pos);
        if (d <= m.type.attackRange) {
          m.path = null;
          m.facing = Math.atan2(target.pos.y - m.pos.y, target.pos.x - m.pos.x);
          if (this.time >= m.nextAttackAt) {
            m.nextAttackAt = this.time + m.type.attackCooldown;
            if (!this.tryMonsterSkill(m, "attack", target)) this.strikePlayer(m, target, null);
          }
        } else if (!m.type.ai.immobile) {
          this.rollMonsterSkills(m, "chase", target);
          if (m.casting) return;
          if (!m.path || m.path.length === 0 || this.time >= m.nextRepathAt) {
            m.path = findPath(this.zone.info, m.pos, target.pos, radius);
            m.nextRepathAt = this.time + config.auto.repathInterval;
          }
          if (m.path) this.followPath(m, m.path, this.monsterSpeed(m), dt, () => distance(m.pos, target.pos) <= m.type.attackRange, radius);
        }
        return;
      }
    }

    // Retour au point d'apparition après une poursuite abandonnée.
    if (m.returning) {
      if (!m.path || m.path.length === 0) m.path = findPath(this.zone.info, m.pos, m.spawn, radius) ?? [];
      this.followPath(m, m.path, Math.max(m.type.speed, 1) * 1.5, dt, undefined, radius);
      if (m.path.length === 0) m.returning = false;
      return;
    }

    this.rollMonsterSkills(m, "idle", null);
    if (m.casting || m.type.ai.immobile) return;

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
    if (m.wanderDir.x !== 0 || m.wanderDir.y !== 0) {
      m.facing = Math.atan2(m.wanderDir.y, m.wanderDir.x);
      m.pos = stepMovement(this.zone.info, m.pos, m.wanderDir, dt, m.type.speed * 0.5, radius);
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
  private tryMonsterSkill(m: Monster, state: "attack" | "chase" | "idle", target: Player | null): boolean {
    for (const skill of m.type.skills) {
      if (!skill.states.includes(state)) continue;
      if (this.time < (m.skillReadyAt.get(skill.id) ?? 0)) continue;
      if (skill.effect.kind === "cloak" && m.hidden) continue;
      if (skill.effect.kind === "guard" && this.time < m.guardUntil) continue;
      if (skill.effect.kind === "haste" && this.time < m.hasteUntil) continue;
      if (skill.effect.kind === "attack" && !target) continue;
      if (this.rng() * 1000 >= skill.ratePermil) continue;
      m.skillReadyAt.set(skill.id, this.time + skill.delayMs / 1000);
      const targetId = skill.effect.kind === "attack" ? target!.id : null;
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

  private applyMonsterSkill(m: Monster, skill: MonsterSkill, target: Player | null): void {
    const effect = skill.effect;
    switch (effect.kind) {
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
      case "attack":
        if (!target || target.respawnAt !== null || distance(m.pos, target.pos) > m.type.attackRange + 0.5) return;
        for (let i = 0; i < effect.hits && target.respawnAt === null; i++) this.strikePlayer(m, target, effect);
        return;
    }
  }

  /**
   * Frappe d'un monstre sur un joueur. Attaque normale (`skill` nul) : HIT contre FLEE (moins de FLEE à plus
   * de 2 assaillants), esquive parfaite, élément neutre. Compétence : touche toujours, à son ratio et son élément.
   */
  private strikePlayer(m: Monster, p: Player, skill: Extract<MonsterSkill["effect"], { kind: "attack" }> | null): void {
    // Attaquer révèle un monstre camouflé.
    m.hidden = false;
    const attackElement = skill?.element ?? "neutral";
    let elementPct = elementModifier(attackElement, PLAYER_DEF_ELEMENT.element, PLAYER_DEF_ELEMENT.level);
    if (elementPct <= 0) return;
    // Âmes portées : dégâts reçus réduits selon la race du monstre et l'élément de la frappe.
    const fromRace = Math.min(100, p.souls.reduceFromRace[m.type.race] ?? 0);
    const fromElement = Math.min(100, p.souls.reduceFromElement[attackElement] ?? 0);
    elementPct = Math.floor((((elementPct * (100 - fromRace)) / 100) * (100 - fromElement)) / 100);
    const st = monsterStats(m.type);
    const keep = 1 - this.monsterDebuffPct(m, "attack") / 100;
    const attacker: PhysicalAttacker = {
      kind: "monster",
      atkMin: Math.floor(st.atkMin * keep),
      atkMax: Math.floor(st.atkMax * keep),
      hit: st.hit,
    };
    let attackers = 0;
    for (const o of this.monsters.values()) if (o.respawnAt === null && o.aggroTarget === p.id) attackers++;
    const defender = this.playerDefender(p);
    const out = physicalAttack(
      attacker,
      defender,
      { ratioPct: skill?.ratioPct ?? 100, basic: skill === null, multiplierPct: elementPct, flee: fleeUnderPressure(defender.flee, attackers) },
      this.rng,
    );
    p.lastDamagedAt = this.time;
    this.standUp(p);
    if (out.result === "miss") {
      this.events.push({ t: "event", kind: "miss", target: p.id, source: m.id, ...(out.perfect ? { perfect: true as const } : {}) });
      return;
    }
    const amount = Math.min(out.amount, Math.ceil(p.hp));
    p.hp -= amount;
    this.events.push({ t: "event", kind: "damage", target: p.id, source: m.id, amount });
    if (p.hp <= 0) this.killPlayer(p, m.id);
  }
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
