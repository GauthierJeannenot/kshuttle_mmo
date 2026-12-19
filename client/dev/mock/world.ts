/**
 * Monde du serveur FACTICE : déplacement (simulation partagée), `move_to`, combat automatique simple,
 * compétences, monstres qui ripostent, XP et niveaux, butin individuel, paliers de chasse.
 *
 * Volontairement simple : il sert à essayer le client, pas à préfigurer le vrai serveur.
 * Le monde n'émet que des messages du contrat, via `out` (un destinataire ou toute la zone).
 */
import {
  ATTRIBUTE_MAX,
  ATTRIBUTES,
  attributeCost,
  attributePointsAt,
  GLOBAL_COOLDOWN_MS,
  MAX_LEVEL,
  REGEN,
  type Attribute,
  type DerivedStats,
  LIMITS,
  SERVER_TICK_HZ,
  SNAPSHOT_HZ,
  CURABLE_AILMENTS,
  type ActiveBuff,
  type AutoCombatConfig,
  type ClientMessage,
  type EntityId,
  type EntityState,
  type EquipSlot,
  DAILY_QUESTS,
  NPC,
  type DailyQuest,
  type HuntProgress,
  type NpcRole,
  type ItemInstance,
  type RejectReason,
  type BaseClass,
  type Job,
  AFFIXES,
  AUTO_SKILL_SLOTS,
  SUPPORT_SKILL_SLOTS,
  EFFECT_TICK_MS,
  EVOLUTION_BASE,
  isEvolution,
  JOB_WEAPONS,
  jobXpToNext,
  MAX_JOB_LEVEL,
  EVOLUTION_MIN_LEVEL,
  FORGE_ELEMENT_STONES,
  REFINE,
  TWO_HANDED,
  type SelfState,
  type HomunState,
  type Evolution,
  HOMUNCULUS,
  type ServerMessage,
  type Vec2,
  VENDING,
  type VendingSale,
  BONUS_HOUR,
} from "../../../shared/protocol";
import { collides, isBlockedTile, normalize, PLAYER_SPEED, stepMovement, TICK_SECONDS } from "../../../shared/simulation";
import {
  skillLevel,
  treeOf,
  usableBy,
  EQUIPMENT,
  makeEquipment,
  makeRecipes,
  makeStack,
  newUid,
  equipStateOf,
  rollAffix,
  SOULS,
  starterWeapon,
  makeZone,
  mockHunt,
  ALLOY,
  MONSTER_TYPES,
  monsterStats,
  POTION,
  SHOP,
  START_CURRENCY,
  SKILLS,
  skillInfo,
  SPAWN,
  type MonsterType,
  HOMUN_SKILLS,
  mockHomun,
} from "./content";

const TICK_MS = 1000 / SERVER_TICK_HZ;
const MONSTER_RESPAWN_MS = 8000;
const PLAYER_RESPAWN_MS = 4000;
const MONSTER_SPEED = 1.2;
const MONSTER_CHASE_SPEED = 2.6;
const MONSTER_ATTACK_RANGE = 1.4;
const MONSTER_ATTACK_MS = 1600;
const LEASH_DISTANCE = 11;
const AUTO_SEARCH_RADIUS = 18;
const REGEN_DELAY_MS = 5000;
/** Taille de l'inventaire publiée dans `welcome`. */
export const INVENTORY_SIZE = 60;
/** Fenêtre « en combat » après la dernière frappe donnée ou reçue (bloque `set_role`). */
const COMBAT_WINDOW_MS = 5000;

/** Statistiques internes du factice, tirées des attributs et de l'équipement (formules simplifiées de Ragnarok). */
interface MockStats {
  maxHp: number;
  attack: number;
  defense: number;
  power: number;
  heal: number;
  hit: number;
  crit: number;
}

/** Palier de Ragnarok `floor(x / n)²` lissé : monte en ligne droite entre deux paliers (copie du serveur). */
function steppedSquare(x: number, n: number): number {
  const q = x / n;
  const k = Math.floor(q);
  return k * k + (q - k) * (2 * k + 1);
}

function baseAttributes(): Record<Attribute, number> {
  return { str: 1, agi: 1, vit: 1, int: 1, dex: 1, luk: 1 };
}

/** Points dépensés pour amener des attributs de 1 à leur valeur. */
function spentPoints(a: Record<Attribute, number>): number {
  let total = 0;
  for (const k of ATTRIBUTES) for (let v = 1; v < a[k]; v++) total += attributeCost(v);
  return total;
}

type SkillDef = (typeof SKILLS)[number];

interface Entity extends EntityState {
  spawn: Vec2;
  deadUntil: number | null;
  /** Dernier coup reçu (pour la régénération). */
  lastHitAt: number;
}

interface Monster extends Entity {
  kind: "monster";
  type: MonsterType;
  attack: number;
  defense: number;
  flee: number;
  xp: number;
  wanderDir: Vec2;
  wanderUntil: number;
  /** Joueur poursuivi (riposte). */
  aggro: EntityId | null;
  nextAttackAt: number;
  returning: boolean;
}

export interface Character extends Entity {
  kind: "player";
  /** Classe du personnage (2.20 : une seule). */
  job: Job;
  /** Niveau et XP de métier : classe de départ, puis évolution. */
  jobs: Partial<Record<Job, { level: number; xp: number }>>;
  /** Build actif (2.20). Le factice garde points, compétences et ordre par build, mais un seul équipement commun. */
  build: number;
  /** Compétences apprises du build actif, par arbre. */
  skills: { base: Record<string, number>; evolution: Record<string, number> };
  /** Points, compétences et ordre des builds inactifs. */
  presets: Record<number, { attributes: Record<Attribute, number>; skills: Character["skills"]; skillOrder: string[]; supportOrder: string[] }>;
  /** Renforts actifs (temps serveur) et file du bouton de soutien. */
  buffs: ActiveBuff[];
  supportQueue: string[];
  xp: number;
  currency: number;
  huntCurrency: number;
  /** Attributs du build actif (sans bonus). Points restants = `attributePointsAt(level)` − dépensés. */
  attributes: Record<Attribute, number>;
  seated: boolean;
  /** Heure de bonus (2.25) : temps restant (ms) et allumée depuis (ms Unix), `null` = en pause. */
  bonusMs: number;
  bonusSince: number | null;
  /** Incantation en cours (temps simulé de fin). */
  cast: { skill: string; target: EntityId; until: number } | null;
  nextRegenAt: number;
  auto: { enabled: boolean; config: AutoCombatConfig };
  equipment: Partial<Record<EquipSlot, ItemInstance>>;
  inventory: ItemInstance[];
  cooldownsUntil: Record<string, number>;
  /** Fin de la recharge globale, en temps serveur. */
  globalCooldownUntil: number;
  /** Dernière frappe donnée à un monstre (temps simulé). */
  lastAttackAt: number;
  potionReadyAt: number;
  /** Soin de potion en cours (temps simulé, ms) : une seule potion de PV à la fois, soin étalé. */
  potionHeal: { until: number; nextAt: number; perTick: number; carry: number; ticksLeft: number } | null;
  focus: EntityId | null;
  autoTarget: EntityId | null;
  path: Vec2[] | null;
  /** Tick du dernier `move` non nul appliqué. */
  lastManualTick: number;
  /** Paliers de chasse : progression par type de monstre. */
  hunts: Record<string, HuntProgress>;
  /** Pilotée par le factice (compagnon) plutôt que par un client. */
  bot: boolean;
  /** Coffre (contrat 2.4). */
  storage: ItemInstance[];
  /** Chariot (contrat 2.16). */
  cartItems: ItemInstance[];
  /** Homoncule (contrat 2.21), sans présence dans le monde dans le factice. */
  homunState: HomunState | null;
  /** Échoppe ouverte (contrat 2.17), `null` = fermée. Les objets restent dans l'inventaire. */
  shop: MockShop | null;
  /** Quêtes journalières (le factice ne les remet jamais à zéro). */
  quests: DailyQuest[];
  /** Quêtes prises chez la messagère (contrat 2.6) : les victoires ne comptent qu'ensuite. */
  questsTaken: boolean;
  /**
   * Automatisation des quêtes. Version simplifiée du factice (une seule zone) : le personnage
   * chasse le monstre de la quête en cours ; il ne revient pas la rendre seul.
   */
  questAuto: boolean;
}

/** Échoppe du factice (2.17) : lignes par uid d'inventaire (joueur) ou objets propres (échoppe de démonstration). */
interface MockShop {
  title: string;
  entries: Array<{ uid: string; quantity: number; price: number }>;
  sales: VendingSale[];
  earned: number;
}

/** Échoppe de démonstration, tenue hors ligne près du point d'apparition. */
const DEMO_VENDOR = {
  id: "vend1",
  name: "Hildr",
  pos: { x: SPAWN.x - 5, y: SPAWN.y + 3 },
  title: "Potions et défenses",
  items: [
    { item: makeStack(POTION.def, POTION.name, "consumable", "common", 40), price: 12 },
    { item: makeStack("rime_tusk", "Défense de givre", "material", "common", 25), price: 30 },
    { item: makeEquipment(EQUIPMENT[0]!), price: 450 },
  ],
};

/** PNJ du factice, près du point d'apparition. */
const MOCK_NPCS: { id: string; name: string; role: NpcRole; pos: Vec2 }[] = [
  { id: "npc1", name: "Gardienne du coffre", role: "storage", pos: { x: SPAWN.x + 3, y: SPAWN.y } },
  { id: "npc2", name: "Messagère", role: "quests", pos: { x: SPAWN.x - 3, y: SPAWN.y } },
];
export const STORAGE_SIZE = 100;

export type Outbox = (to: EntityId | "zone", msg: ServerMessage) => void;

export class MockWorld {
  readonly zone = makeZone();
  readonly entities = new Map<EntityId, Entity>();
  tick = 0;
  /** Temps simulé, en ms (avance de TICK_MS par tick). */
  time = 0;
  private nextId = 1;
  private readonly queues = new Map<EntityId, { seq: number; dir: Vec2 }[]>();
  private readonly ackSeq = new Map<EntityId, number>();
  private readonly lastSelf = new Map<EntityId, string>();
  private readonly dirtyInventory = new Set<EntityId>();
  /** Horloge murale au tick 0 : le temps serveur publié vaut `wallBase + time`. */
  private readonly wallBase = Date.now();

  constructor(private readonly out: Outbox) {
    for (const type of MONSTER_TYPES) {
      for (let i = 0; i < type.count; i++) this.spawnMonster(type);
    }
  }

  // --- Personnages -----------------------------------------------------------------

  /** Essais (`MOCK_JOB` = une évolution) : classe de départ au métier maximal, puis évolution. */
  forceEvolution(c: Character, job: Evolution): void {
    c.jobs = { [EVOLUTION_BASE[job]]: { level: MAX_JOB_LEVEL, xp: 0 }, [job]: { level: 1, xp: 0 } };
    c.job = job;
    // Alchimiste : Appel de l'homoncule déjà appris (absent des compétences factices), pour essayer l'homoncule.
    if (job === "alchemist") c.skills.evolution = { mokkurkalfi_call: 1 };
    this.refreshMaxHp(c);
  }

  createCharacter(name: string, job: BaseClass, bot = false): Character {
    const pos = this.freeSpot(SPAWN, 3);
    const c: Character = {
      id: `p${this.nextId++}`,
      kind: "player",
      name,
      pos,
      facing: 0,
      hp: 1,
      maxHp: 1,
      level: 1,
      job,
      jobs: { [job]: { level: bot ? 10 : 1, xp: 0 } },
      // Marchand du factice : Chariot appris d'office pour essayer le chariot tout de suite (2.16).
      skills: { base: job === "merchant" ? { pushcart: 1 } : {}, evolution: {} },
      build: 0,
      presets: {},
      spawn: { ...SPAWN },
      deadUntil: null,
      lastHitAt: -Infinity,
      xp: 0,
      currency: START_CURRENCY,
      huntCurrency: 0,
      attributes: baseAttributes(),
      seated: false,
      bonusMs: BONUS_HOUR.durationMs,
      bonusSince: null,
      cast: null,
      nextRegenAt: 0,
      auto: { enabled: bot, config: { skillOrder: [], supportOrder: [], targets: "all", potionBelowPct: 35, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [...CURABLE_AILMENTS], bosses: "avoid" } },
      equipment: { weapon: makeEquipment(starterWeapon(job), { refine: 0, affixes: [], souls: [null] }) },
      inventory: [
        makeStack(POTION.def, POTION.name, "consumable", POTION.rarity, 5),
        // Composants et alliage pour essayer la forge et le raffinage tout de suite.
        makeStack("mat_bark", "Écorce noueuse", "material", "common", 12),
        makeStack(ALLOY.def, ALLOY.name, "material", ALLOY.rarity, 3),
        makeStack("soul_ash_wolf", "Âme de loup de cendre", "soul", "epic", 1),
      ],
      cooldownsUntil: {},
      buffs: [],
      supportQueue: [],
      globalCooldownUntil: 0,
      lastAttackAt: -Infinity,
      potionReadyAt: 0,
      potionHeal: null,
      focus: null,
      autoTarget: null,
      path: null,
      lastManualTick: -Infinity,
      hunts: {},
      bot,
      storage: [],
      cartItems: [],
      homunState: null,
      shop: null,
      questsTaken: false,
      questAuto: false,
      quests: MONSTER_TYPES.slice(0, DAILY_QUESTS.perDay).map((t, i) => ({
        id: `q${i + 1}`,
        monsterType: t.id,
        target: 20 + 10 * i,
        kills: 0,
        claimed: false,
        reward: { currency: 15, xp: 50 * (i + 1), jobXp: 20 * (i + 1), item: { item: t.material.def, name: t.material.name, rarity: t.material.rarity, quantity: 3 } },
      })),
    };
    c.maxHp = this.stats(c).maxHp;
    c.hp = c.maxHp;
    return c;
  }

  /** Le personnage entre dans la zone. */
  enter(c: Character): void {
    this.entities.set(c.id, c);
    this.queues.set(c.id, []);
    this.ackSeq.set(c.id, 0);
    this.lastSelf.delete(c.id);
    c.path = null;
    c.focus = null;
  }

  leave(id: EntityId): void {
    this.entities.delete(id);
    this.queues.delete(id);
    this.ackSeq.delete(id);
    for (const e of this.entities.values()) {
      if (e.kind === "monster") {
        const m = e as Monster;
        if (m.taggedBy === id) m.taggedBy = null;
        if (m.aggro === id) m.aggro = null;
      }
    }
  }

  unspent(c: Character): number {
    return attributePointsAt(c.level) - spentPoints(c.attributes);
  }

  /** Bonus d'équipement par clé (attributs compris). */
  private bonus(c: Character, key: string): number {
    let total = 0;
    for (const item of new Set(Object.values(c.equipment))) total += (item?.equip?.total as Record<string, number> | undefined)?.[key] ?? 0;
    return total;
  }

  private totalAttributes(c: Character): Record<Attribute, number> {
    const out = { ...c.attributes };
    for (const k of ATTRIBUTES) out[k] += this.bonus(c, k);
    return out;
  }

  stats(c: Character): MockStats {
    const a = this.totalAttributes(c);
    const lvl = c.level;
    return {
      maxHp: Math.floor((35 + lvl * 9) * (1 + a.vit / 100)) + this.bonus(c, "maxHp"),
      attack: Math.floor(a.str + steppedSquare(a.str, 10) + a.dex / 5 + a.luk / 5) + this.bonus(c, "atk"),
      defense: this.bonus(c, "def") + a.vit,
      power: Math.floor(a.int + steppedSquare(a.int, 7)) + this.bonus(c, "matk"),
      heal: Math.floor(((lvl + a.int) / 8) * 8),
      hit: lvl + a.dex,
      crit: 10 + Math.floor((a.luk * 10) / 3),
    };
  }

  derived(c: Character): DerivedStats {
    const a = this.totalAttributes(c);
    const s = this.stats(c);
    const amotion = 700 - Math.floor((700 * (4 * a.agi + a.dex)) / 1000);
    return {
      maxHp: s.maxHp,
      atk: s.attack - this.bonus(c, "atk"),
      weaponAtk: this.bonus(c, "atk"),
      matkMin: Math.floor(a.int + steppedSquare(a.int, 7)),
      matkMax: Math.floor(a.int + steppedSquare(a.int, 5)),
      def: this.bonus(c, "def"),
      defSoft: a.vit,
      mdef: 0,
      mdefSoft: Math.floor(a.int + a.vit / 2),
      hit: s.hit,
      flee: c.level + a.agi,
      perfectDodge: 10 + a.luk,
      crit: s.crit,
      aspd: Math.floor((2000 - amotion) / 10),
      attackDelayMs: amotion * 2,
      castPct: Math.max(0, Math.round(100 - (a.dex * 100) / 150)),
      delayPct: 0,
      moveSpeedPct: 0,
      damageReductionPct: 0,
      rangedReductionPct: 0,
      reflectPct: 0,
      blockPct: 0,
    };
  }

  xpToNext(level: number): number {
    return level >= MAX_LEVEL ? 0 : Math.round(25 * level ** 1.6);
  }

  /** Temps de bonus restant (2.25), décompté depuis l'allumage. */
  private bonusLeft(c: Character): number {
    return Math.max(0, c.bonusMs - (c.bonusSince === null ? 0 : Date.now() - c.bonusSince));
  }

  selfState(c: Character): SelfState {
    return {
      level: c.level,
      xp: c.xp,
      xpToNext: this.xpToNext(c.level),
      currency: c.currency,
      huntCurrency: c.huntCurrency,
      inventorySize: INVENTORY_SIZE,
      cartSize: this.cartSize(c),
      job: c.job,
      jobLevel: this.jobLevel(c),
      jobXp: c.jobs[c.job]?.xp ?? 0,
      jobXpToNext: jobXpToNext(c.job, this.jobLevel(c)),
      build: c.build,
      jobs: Object.fromEntries(Object.entries(c.jobs).map(([j, p]) => [j, p!.level])),
      skills: {
        base: { levels: { ...c.skills.base }, points: this.treeTotal(c, "base") - this.spent(c.skills.base) },
        evolution: isEvolution(c.job) ? { levels: { ...c.skills.evolution }, points: this.treeTotal(c, "evolution") - this.spent(c.skills.evolution) } : null,
      },
      attributes: { ...c.attributes },
      attributeBonus: Object.fromEntries(ATTRIBUTES.map((k) => [k, this.bonus(c, k)])) as Record<Attribute, number>,
      derived: this.derived(c),
      unspentPoints: this.unspent(c),
      casting: c.cast ? { skill: c.cast.skill, target: c.cast.target, until: this.wallBase + c.cast.until } : null,
      sitting: c.seated,
      bonus: { remainingMs: this.bonusLeft(c), active: c.bonusSince !== null && this.bonusLeft(c) > 0, resetAt: Date.now() + 86_400_000 },
      autoCombat: { enabled: c.auto.enabled, config: structuredClone(c.auto.config), target: c.auto.enabled ? c.autoTarget : null },
      equipment: structuredClone(c.equipment),
      // Équipement commun à tous les builds dans le factice : rien n'est porté ailleurs.
      wornElsewhere: [],
      cooldownsUntil: { ...c.cooldownsUntil },
      globalCooldownUntil: c.globalCooldownUntil > this.wall() ? c.globalCooldownUntil : 0,
      itemCooldownUntil: c.potionReadyAt > this.time ? this.wallBase + c.potionReadyAt : 0,
      buffs: c.buffs.filter((b) => b.until > this.wall()),
      hots: c.potionHeal ? [{ item: POTION.def, source: c.id, until: this.wallBase + c.potionHeal.until }] : [],
      inCombat: this.time - Math.max(c.lastHitAt, c.lastAttackAt) < COMBAT_WINDOW_MS,
      hunts: structuredClone(c.hunts),
      quests: structuredClone(c.quests),
      questsResetAt: this.wallBase + 24 * 3600_000,
      questsTaken: c.questsTaken,
      questAuto: c.questAuto,
      ...(c.homunState ? { homun: structuredClone(c.homunState) } : {}),
      ...(c.shop ? { vending: { title: c.shop.title, entries: this.shopView(c.id)!.entries, sales: structuredClone(c.shop.sales), earned: c.shop.earned } } : {}),
    };
  }

  /** Temps serveur publié (`serverTime`, `cooldownsUntil`) : horloge murale calée sur le temps simulé. */
  wall(): number {
    return this.wallBase + this.time;
  }

  skillInfos() {
    return SKILLS.map(skillInfo);
  }

  ackOf(id: EntityId): number {
    return this.ackSeq.get(id) ?? 0;
  }

  // --- Intentions -------------------------------------------------------------------

  handle(c: Character, msg: ClientMessage): void {
    // Échoppe ouverte (2.17) : seuls `move` (sans effet) et `vend_close` passent ici.
    if (c.shop && msg.t !== "vend_close") {
      if (msg.t !== "move") this.reject(c, msg.t, "vending");
      return;
    }
    switch (msg.t) {
      case "move": {
        if (msg.seq <= this.ackOf(c.id)) return;
        const q = this.queues.get(c.id)!;
        if (q.length > 0 && msg.seq <= q[q.length - 1]!.seq) return;
        q.push({ seq: msg.seq, dir: normalize(msg.dir) });
        while (q.length > LIMITS.moveQueueMax) q.shift();
        break;
      }
      case "move_to": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        const path = this.findPath(c.pos, msg.pos);
        if (!path) return this.reject(c, msg.t, "unreachable");
        c.path = path;
        c.questAuto = false;
        break;
      }
      case "use_skill":
        c.questAuto = false;
        this.manualSkill(c, msg.skill, msg.target);
        break;
      case "use_support": {
        const list = c.auto.config.supportOrder.filter((id) => this.learned(c, id) > 0);
        if (list.length === 0) return this.reject(c, msg.t, "invalid_skill");
        c.supportQueue = list;
        break;
      }
      case "focus": {
        const t = msg.target ? this.entities.get(msg.target) : undefined;
        c.focus = t && t.kind === "monster" ? t.id : null;
        break;
      }
      case "auto_toggle":
        c.questAuto = false;
        c.auto.enabled = msg.enabled;
        if (!msg.enabled) c.autoTarget = null;
        break;
      case "auto_config": {
        const known = new Set(SKILLS.map((s) => s.id));
        if (![...msg.config.skillOrder, ...msg.config.supportOrder].every((s) => known.has(s))) return this.reject(c, msg.t, "invalid_target");
        c.auto.config = structuredClone(msg.config);
        // Comme le serveur : apprises seulement, renforts dans la liste de soutien, le reste sur la barre.
        const isSupport = (id: string) => !!SKILLS.find((s) => s.id === id)?.support;
        c.auto.config.skillOrder = c.auto.config.skillOrder.filter((id) => this.learned(c, id) > 0 && !isSupport(id));
        c.auto.config.supportOrder = c.auto.config.supportOrder.filter((id) => this.learned(c, id) > 0 && isSupport(id));
        c.questAuto = false;
        if (c.autoTarget && !this.allowedTarget(c, this.entities.get(c.autoTarget) as Monster | undefined)) c.autoTarget = null;
        break;
      }
      case "equip": {
        const idx = c.inventory.findIndex((i) => i.uid === msg.item);
        const item = c.inventory[idx];
        const e = item?.equip;
        if (!item || !e) return this.reject(c, msg.t, "invalid_item");
        if (!e.jobs.includes(c.job) || (e.weapon && !JOB_WEAPONS[c.job].includes(e.weapon.type))) return this.reject(c, msg.t, "wrong_job");
        if (e.minLevel > c.level) return this.reject(c, msg.t, "not_unlocked");
        const slots: EquipSlot[] = e.locations.map((l) => (l === "accessory" ? (c.equipment.accessory_1 ? "accessory_2" : "accessory_1") : l));
        if (e.weapon && TWO_HANDED.includes(e.weapon.type)) slots.push("shield");
        const heldType = c.equipment.weapon?.equip?.weapon?.type;
        if (e.locations.includes("shield") && heldType && TWO_HANDED.includes(heldType)) return this.reject(c, msg.t, "invalid_item");
        c.inventory.splice(idx, 1);
        for (const slot of slots) {
          const prev = c.equipment[slot];
          if (!prev) continue;
          for (const s2 of Object.keys(c.equipment) as EquipSlot[]) if (c.equipment[s2]?.uid === prev.uid) delete c.equipment[s2];
          c.inventory.push(prev);
        }
        for (const slot of slots) if (slot !== "shield" || e.locations.includes("shield")) c.equipment[slot] = item;
        this.refreshMaxHp(c);
        this.dirtyInventory.add(c.id);
        break;
      }
      case "unequip": {
        const item = c.equipment[msg.slot];
        if (!item) return this.reject(c, msg.t, "invalid_item");
        if (c.inventory.length >= INVENTORY_SIZE) return this.reject(c, msg.t, "inventory_full");
        for (const s2 of Object.keys(c.equipment) as EquipSlot[]) if (c.equipment[s2]?.uid === item.uid) delete c.equipment[s2];
        c.inventory.push(item);
        this.refreshMaxHp(c);
        this.dirtyInventory.add(c.id);
        break;
      }
      case "raise_attribute": {
        const value = c.attributes[msg.attribute];
        if (value + msg.amount > ATTRIBUTE_MAX) return this.reject(c, msg.t, "attribute_max");
        let cost = 0;
        for (let v = value; v < value + msg.amount; v++) cost += attributeCost(v);
        if (cost > this.unspent(c)) return this.reject(c, msg.t, "not_enough_points");
        c.attributes[msg.attribute] += msg.amount;
        this.refreshMaxHp(c);
        break;
      }
      case "bonus_toggle":
        if (msg.enabled && this.bonusLeft(c) <= 0) return this.reject(c, msg.t, "conditions");
        c.bonusMs = this.bonusLeft(c);
        c.bonusSince = msg.enabled ? Date.now() : null;
        break;
      case "sit":
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        c.seated = msg.sitting;
        if (c.seated) {
          c.path = null;
          c.cast = null;
        }
        break;
      case "set_build": {
        if (this.time - Math.max(c.lastHitAt, c.lastAttackAt) < COMBAT_WINDOW_MS) return this.reject(c, msg.t, "in_combat");
        this.switchBuild(c, msg.build);
        break;
      }
      case "reset_attributes": {
        if (this.time - Math.max(c.lastHitAt, c.lastAttackAt) < COMBAT_WINDOW_MS) return this.reject(c, msg.t, "in_combat");
        c.attributes = baseAttributes();
        this.refreshMaxHp(c);
        break;
      }
      case "evolve": {
        if (this.time - Math.max(c.lastHitAt, c.lastAttackAt) < COMBAT_WINDOW_MS) return this.reject(c, msg.t, "in_combat");
        if (c.job === msg.job) break;
        if (isEvolution(c.job) || EVOLUTION_BASE[msg.job] !== c.job || (c.jobs[c.job]?.level ?? 0) < MAX_JOB_LEVEL || c.level < EVOLUTION_MIN_LEVEL) {
          return this.reject(c, msg.t, "not_unlocked");
        }
        // Définitive (2.20) : chaque build garde son arbre de départ, l'arbre de l'évolution part vide.
        c.job = msg.job;
        c.jobs[msg.job] = { level: 1, xp: 0 };
        c.skills.evolution = {};
        for (const p of Object.values(c.presets)) p.skills.evolution = {};
        this.refreshMaxHp(c);
        break;
      }
      case "learn_skill": {
        const s = SKILLS.find((k) => k.id === msg.skill);
        const tree = s ? treeOf(s, c.job) : null;
        if (!s || !tree || s.basic) return this.reject(c, msg.t, "invalid_skill");
        const lv = c.skills[tree][s.id] ?? 0;
        if (lv >= s.maxLevel) return this.reject(c, msg.t, "skill_max");
        if (this.treeTotal(c, tree) - this.spent(c.skills[tree]) < 1) return this.reject(c, msg.t, "not_enough_points");
        if (!s.requires.every((r) => this.learned(c, r.skill) >= r.level)) return this.reject(c, msg.t, "requirements");
        c.skills[tree][s.id] = lv + 1;
        const order = s.support ? c.auto.config.supportOrder : c.auto.config.skillOrder;
        if (lv === 0 && s.target !== "passive" && order.length < (s.support ? SUPPORT_SKILL_SLOTS : AUTO_SKILL_SLOTS)) order.push(s.id);
        break;
      }
      case "reset_skills": {
        if (this.time - Math.max(c.lastHitAt, c.lastAttackAt) < COMBAT_WINDOW_MS) return this.reject(c, msg.t, "in_combat");
        if (msg.tree === "evolution" && !isEvolution(c.job)) return this.reject(c, msg.t, "invalid_skill");
        c.skills[msg.tree] = {};
        c.auto.config.skillOrder = c.auto.config.skillOrder.filter((id) => this.learned(c, id) > 0);
        c.auto.config.supportOrder = c.auto.config.supportOrder.filter((id) => this.learned(c, id) > 0);
        break;
      }
      case "use_item": {
        const potion = c.inventory.find((i) => i.uid === msg.item);
        if (!potion || potion.kind !== "consumable") return this.reject(c, msg.t, "invalid_item");
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        if (this.time < c.potionReadyAt || c.potionHeal) return this.reject(c, msg.t, "cooldown");
        this.drinkPotion(c, potion);
        break;
      }
      case "buy": {
        const offer = SHOP.find((o) => o.item === msg.item);
        if (!offer || !Number.isInteger(msg.quantity) || msg.quantity < 1 || msg.quantity > LIMITS.buyMax) {
          return this.reject(c, msg.t, "invalid_item");
        }
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        if (offer.price * msg.quantity > c.currency) return this.reject(c, msg.t, "not_enough_currency");
        const stack = c.inventory.find((i) => i.def === offer.item);
        if (!stack && c.inventory.length >= INVENTORY_SIZE) return this.reject(c, msg.t, "inventory_full");
        c.currency -= offer.price * msg.quantity;
        if (stack) stack.quantity += msg.quantity;
        else c.inventory.push(makeStack(POTION.def, POTION.name, "consumable", POTION.rarity, msg.quantity));
        this.dirtyInventory.add(c.id);
        break;
      }
      case "storage_deposit":
      case "storage_withdraw": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        if (!this.nearNpc(c, "storage")) return this.reject(c, msg.t, "too_far");
        const [from, to, size, full] =
          msg.t === "storage_deposit"
            ? ([c.inventory, c.storage, STORAGE_SIZE, "storage_full"] as const)
            : ([c.storage, c.inventory, INVENTORY_SIZE, "inventory_full"] as const);
        const idx = from.findIndex((i) => i.uid === msg.item);
        const item = from[idx];
        if (!item || !Number.isInteger(msg.quantity) || msg.quantity < 1 || msg.quantity > item.quantity) return this.reject(c, msg.t, "invalid_item");
        const stack = item.kind !== "equipment" ? to.find((i) => i.def === item.def && i.rarity === item.rarity) : undefined;
        if (!stack && to.length >= size) return this.reject(c, msg.t, full);
        const whole = msg.quantity === item.quantity;
        const moved = { ...structuredClone(item), uid: whole ? item.uid : `${item.uid}-${this.tick}`, quantity: msg.quantity };
        if (whole) from.splice(idx, 1);
        else item.quantity -= msg.quantity;
        if (stack) stack.quantity += msg.quantity;
        else to.push(moved);
        this.dirtyInventory.add(c.id);
        this.out(c.id, { t: "storage", items: structuredClone(c.storage) });
        break;
      }
      case "homun_create": {
        if (c.job !== "alchemist") return this.reject(c, msg.t, "not_unlocked");
        if (this.time - Math.max(c.lastHitAt, c.lastAttackAt) < COMBAT_WINDOW_MS) return this.reject(c, msg.t, "in_combat");
        // Le factice donne d'emblée un homoncule de niveau 9 (3 points) pour essayer la fenêtre.
        c.homunState = mockHomun(msg.species, 9);
        break;
      }
      case "homun_learn": {
        const h = c.homunState;
        const s = HOMUN_SKILLS.find((k) => k.id === msg.skill);
        if (!h) return this.reject(c, msg.t, "not_unlocked");
        if (!s || s.species !== h.species) return this.reject(c, msg.t, "invalid_skill");
        const level = h.skills[s.id] ?? 0;
        const reqOk = !s.requires || (h.skills[s.requires.skill] ?? 0) >= s.requires.level;
        const ultOk = !s.ultimate || (h.evolved && h.intimacy >= HOMUNCULUS.evolveIntimacy);
        if (level >= s.maxLevel) return this.reject(c, msg.t, "invalid_skill");
        if (!reqOk || !ultOk) return this.reject(c, msg.t, "not_unlocked");
        if (h.skillPoints <= 0) return this.reject(c, msg.t, "not_enough_points");
        h.skills[s.id] = level + 1;
        h.skillPoints -= 1;
        break;
      }
      case "homun_evolve": {
        const h = c.homunState;
        const stone = c.inventory.findIndex((i) => i.def === HOMUNCULUS.evolveItem);
        if (!h || h.evolved || h.dead || h.intimacy < HOMUNCULUS.evolveIntimacy) return this.reject(c, msg.t, "conditions");
        if (stone < 0) return this.reject(c, msg.t, "not_enough_materials");
        const item = c.inventory[stone]!;
        if (item.quantity > 1) item.quantity -= 1;
        else c.inventory.splice(stone, 1);
        this.dirtyInventory.add(c.id);
        h.evolved = true;
        h.name = HOMUNCULUS.names[h.species][1];
        break;
      }
      case "cart_put":
      case "cart_take": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        if (msg.t === "cart_put" && this.cartSize(c) === 0) return this.reject(c, msg.t, "not_unlocked");
        const [from, to, size, full] =
          msg.t === "cart_put"
            ? ([c.inventory, c.cartItems, this.cartSize(c), "cart_full"] as const)
            : ([c.cartItems, c.inventory, INVENTORY_SIZE, "inventory_full"] as const);
        const idx = from.findIndex((i) => i.uid === msg.item);
        const item = from[idx];
        if (!item || !Number.isInteger(msg.quantity) || msg.quantity < 1 || msg.quantity > item.quantity) return this.reject(c, msg.t, "invalid_item");
        const stack = item.kind !== "equipment" ? to.find((i) => i.def === item.def && i.rarity === item.rarity) : undefined;
        if (!stack && to.length >= size) return this.reject(c, msg.t, full);
        const whole = msg.quantity === item.quantity;
        const moved = { ...structuredClone(item), uid: whole ? item.uid : `${item.uid}-${this.tick}`, quantity: msg.quantity };
        if (whole) from.splice(idx, 1);
        else item.quantity -= msg.quantity;
        if (stack) stack.quantity += msg.quantity;
        else to.push(moved);
        this.dirtyInventory.add(c.id);
        this.out(c.id, { t: "cart", items: structuredClone(c.cartItems) });
        break;
      }
      case "vend_open": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        if (c.shop) return this.reject(c, msg.t, "vending");
        if (this.time - Math.max(c.lastHitAt, c.lastAttackAt) < COMBAT_WINDOW_MS) return this.reject(c, msg.t, "in_combat");
        const title = msg.title.trim();
        const uids = new Set(msg.entries.map((e) => e.item));
        const valid =
          title.length >= 1 &&
          title.length <= VENDING.titleMax &&
          msg.entries.length >= 1 &&
          msg.entries.length <= VENDING.slots &&
          uids.size === msg.entries.length &&
          msg.entries.every((e) => {
            const item = c.inventory.find((i) => i.uid === e.item);
            return item && e.quantity >= 1 && e.quantity <= item.quantity && e.price >= 1 && e.price <= VENDING.priceMax;
          });
        if (!valid) return this.reject(c, msg.t, "invalid_item");
        const near = (p: Vec2) => Math.hypot(p.x - c.pos.x, p.y - c.pos.y) < VENDING.clearance;
        if (MOCK_NPCS.some((n) => near(n.pos)) || near(DEMO_VENDOR.pos) || [...this.entities.values()].some((e) => e !== c && e.kind === "player" && (e as Character).shop && near(e.pos))) {
          return this.reject(c, msg.t, "too_close");
        }
        c.shop = { title, entries: msg.entries.map((e) => ({ uid: e.item, quantity: e.quantity, price: e.price })), sales: [], earned: 0 };
        c.auto.enabled = false;
        c.questAuto = false;
        c.path = null;
        c.seated = true;
        break;
      }
      case "vend_close":
        if (!c.shop) return this.reject(c, msg.t, "not_vending");
        c.shop = null;
        c.seated = false;
        this.out(c.id, { t: "vend_closed", vendor: c.id, reason: "closed" });
        break;
      case "vend_browse": {
        const shop = this.shopView(msg.vendor);
        if (!shop || msg.vendor === c.id) return this.reject(c, msg.t, "invalid_target");
        if (Math.hypot(shop.pos.x - c.pos.x, shop.pos.y - c.pos.y) > VENDING.range) return this.reject(c, msg.t, "too_far");
        this.out(c.id, { t: "vend_shop", vendor: msg.vendor, title: shop.title, entries: shop.entries });
        break;
      }
      case "vend_buy": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        if (c.shop) return this.reject(c, msg.t, "vending");
        const shop = this.shopView(msg.vendor);
        if (!shop || msg.vendor === c.id) return this.reject(c, msg.t, "invalid_target");
        if (Math.hypot(shop.pos.x - c.pos.x, shop.pos.y - c.pos.y) > VENDING.range) return this.reject(c, msg.t, "too_far");
        const line = shop.entries.find((e) => e.item.uid === msg.item);
        if (!line || msg.quantity < 1 || msg.quantity > line.item.quantity || msg.price !== line.price) return this.reject(c, msg.t, "invalid_item");
        const cost = msg.quantity * line.price;
        if (cost > c.currency) return this.reject(c, msg.t, "not_enough_currency");
        c.currency -= cost;
        this.addItem(c, { ...structuredClone(line.item), uid: newUid(), quantity: msg.quantity });
        this.dirtyInventory.add(c.id);
        this.sellFrom(msg.vendor, msg.item, msg.quantity, c.name);
        const after = this.shopView(msg.vendor);
        if (after) this.out(c.id, { t: "vend_shop", vendor: msg.vendor, title: after.title, entries: after.entries });
        else this.out(c.id, { t: "vend_closed", vendor: msg.vendor, reason: "sold_out" });
        break;
      }
      case "forge_ranking":
        this.out(c.id, { t: "forge_ranking", entries: [{ name: "Eitri", points: 120 }, { name: "Brokkr", points: 75 }], points: 0 });
        break;
      case "quest_take": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        if (!this.nearNpc(c, "quests")) return this.reject(c, msg.t, "too_far");
        if (c.quests.every((q) => q.claimed)) return this.reject(c, msg.t, "quest_not_done");
        c.questsTaken = true;
        c.questAuto = true;
        c.path = null;
        break;
      }
      case "quest_auto": {
        if (!msg.enabled) {
          c.questAuto = false;
          break;
        }
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        if (!c.questsTaken) return this.reject(c, msg.t, "quests_not_taken");
        if (c.quests.every((q) => q.claimed)) return this.reject(c, msg.t, "quest_not_done");
        c.questAuto = true;
        c.path = null;
        break;
      }
      case "quest_claim": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        if (!this.nearNpc(c, "quests")) return this.reject(c, msg.t, "too_far");
        const q = c.quests.find((x) => x.id === msg.quest);
        if (!q || q.claimed || q.kills < q.target) return this.reject(c, msg.t, "quest_not_done");
        q.claimed = true;
        c.currency += q.reward.currency;
        c.xp += q.reward.xp;
        this.addJobXp(c, q.reward.jobXp);
        const r = q.reward.item;
        const item = makeStack(r.item, r.name, "material", r.rarity, r.quantity);
        this.addItem(c, item);
        this.dirtyInventory.add(c.id);
        this.out(c.id, { t: "quest_reward", quest: q.id, currency: q.reward.currency, xp: q.reward.xp, jobXp: q.reward.jobXp, items: [item] });
        break;
      }
      case "craft": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        const recipe = makeRecipes(c.level, 1, 1).find((r) => r.id === msg.recipe);
        const def = EQUIPMENT.find((e) => e.def === recipe?.item.def);
        if (!recipe || !def) return this.reject(c, msg.t, "invalid_item");
        if ((msg.stars > 0 || msg.element) && (!def.weapon || recipe.slotted)) return this.reject(c, msg.t, "invalid_item");
        const materials = [...recipe.materials];
        if (msg.stars > 0) materials.push({ item: "star_shard", name: "Éclat d'étoile", quantity: msg.stars });
        if (msg.element) materials.push({ item: FORGE_ELEMENT_STONES[msg.element] ?? "?", name: "Pierre", quantity: 1 });
        if (!this.hasItems(c, materials)) return this.reject(c, msg.t, "not_enough_materials");
        if (c.currency < recipe.currency) return this.reject(c, msg.t, "not_enough_currency");
        if (c.inventory.length >= INVENTORY_SIZE) return this.reject(c, msg.t, "inventory_full");
        this.takeItems(c, materials);
        c.currency -= recipe.currency;
        const chance = Math.min(100, Math.max(1, recipe.baseChance - 15 * msg.stars - (msg.element ? 25 : 0) + 1 + Math.floor(Math.random() * 10)));
        if (Math.random() * 100 >= chance) {
          this.out(c.id, { t: "craft_result", recipe: recipe.id, success: false, chance });
        } else {
          const state = recipe.item.equip ? equipStateOf(recipe.item) : { refine: 0, affixes: [], souls: [] };
          if (msg.stars > 0) state.stars = msg.stars;
          if (msg.element) state.element = msg.element;
          if (msg.stars > 0 || msg.element) state.crafter = c.name;
          const item = makeEquipment(def, state);
          c.inventory.push(item);
          this.out(c.id, { t: "craft_result", recipe: recipe.id, success: true, chance, item: structuredClone(item) });
        }
        this.dirtyInventory.add(c.id);
        break;
      }
      case "refine": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        const found = this.ownedItem(c, msg.item);
        const def = found ? EQUIPMENT.find((e) => e.def === found.def) : undefined;
        if (!found?.equip || !def || found.equip.refine >= REFINE.maxLevel) return this.reject(c, msg.t, "invalid_item");
        const table = def.weapon ? REFINE.weapon[def.weapon.level] : REFINE.armor;
        if (!this.hasItems(c, [{ item: table.material, quantity: 1 }])) return this.reject(c, msg.t, "not_enough_materials");
        if (c.currency < table.currency) return this.reject(c, msg.t, "not_enough_currency");
        this.takeItems(c, [{ item: table.material, quantity: 1 }]);
        c.currency -= table.currency;
        const target = found.equip.refine + 1;
        if (Math.random() * 100 >= (table.rates[found.equip.refine] ?? 0)) {
          this.removeOwned(c, found.uid);
          this.out(c.id, { t: "refine_result", item: found.uid, name: found.name, success: false, refine: found.equip.refine, destroyed: true });
          if (target >= REFINE.announceBreakFrom) this.out("zone", { t: "announce", kind: "refine_break", player: c.name, item: found.name, refine: target });
        } else {
          this.replaceOwned(c, makeEquipment(def, { ...equipStateOf(found), refine: target }, found.uid));
          this.out(c.id, { t: "refine_result", item: found.uid, name: found.name, success: true, refine: target, destroyed: false });
          if (target === REFINE.maxLevel) this.out("zone", { t: "announce", kind: "refine_success", player: c.name, item: found.name, refine: target });
        }
        this.refreshMaxHp(c);
        this.dirtyInventory.add(c.id);
        break;
      }
      case "forge_affix": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        const found = this.ownedItem(c, msg.item);
        const def = found ? EQUIPMENT.find((e) => e.def === found.def) : undefined;
        // Une seule forge d'affixes par objet.
        if (!found?.equip || !def || found.equip.affixes.length > 0) return this.reject(c, msg.t, "invalid_item");
        const cost = found.equip.affixCost;
        if (!this.hasItems(c, cost.materials)) return this.reject(c, msg.t, "not_enough_materials");
        if (c.currency < cost.currency) return this.reject(c, msg.t, "not_enough_currency");
        this.takeItems(c, cost.materials);
        c.currency -= cost.currency;
        const state = equipStateOf(found);
        let x = Math.random() * 100;
        let count = 1;
        for (let i = 0; i < AFFIXES.countWeights.length; i++) if ((x -= AFFIXES.countWeights[i]!) < 0) {
          count = i + 1;
          break;
        }
        for (let i = 0; i < count; i++) state.affixes.push(rollAffix(def, state.affixes.map((a) => a.stat)));
        const item = makeEquipment(def, state, found.uid);
        this.replaceOwned(c, item);
        this.out(c.id, { t: "affix_result", item: structuredClone(item) });
        this.refreshMaxHp(c);
        this.dirtyInventory.add(c.id);
        break;
      }
      case "insert_soul": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        const soul = c.inventory.find((i) => i.uid === msg.soul);
        const found = this.ownedItem(c, msg.item);
        const def = found ? EQUIPMENT.find((e) => e.def === found.def) : undefined;
        const info = soul ? SOULS[soul.def] : undefined;
        if (!soul || !info || !found?.equip || !def) return this.reject(c, msg.t, "invalid_item");
        const state = equipStateOf(found);
        const free = state.souls.indexOf(null);
        const fits = info.location.startsWith("head") ? def.locations.some((l) => l.startsWith("head")) : def.locations.includes(info.location);
        if (free < 0 || !fits) return this.reject(c, msg.t, "invalid_item");
        state.souls[free] = soul.def;
        this.takeItems(c, [{ item: soul.def, quantity: 1 }]);
        this.replaceOwned(c, makeEquipment(def, state, found.uid));
        this.refreshMaxHp(c);
        this.dirtyInventory.add(c.id);
        break;
      }
      case "salvage": {
        if (this.isDead(c)) return this.reject(c, msg.t, "dead");
        const idx = c.inventory.findIndex((i) => i.uid === msg.item);
        const item = c.inventory[idx];
        if (!item || !Number.isInteger(msg.quantity) || msg.quantity < 1 || msg.quantity > item.quantity) return this.reject(c, msg.t, "invalid_item");
        const currency = Math.floor(item.value / 2) * msg.quantity;
        item.quantity -= msg.quantity;
        if (item.quantity <= 0) c.inventory.splice(idx, 1);
        c.currency += currency;
        this.out(c.id, { t: "salvage_result", currency });
        this.dirtyInventory.add(c.id);
        break;
      }
      default:
        break;
    }
  }

  /** Objet de l'inventaire ou porté. */
  private ownedItem(c: Character, uid: string): ItemInstance | undefined {
    return c.inventory.find((i) => i.uid === uid) ?? Object.values(c.equipment).find((i) => i?.uid === uid);
  }

  private replaceOwned(c: Character, item: ItemInstance): void {
    const idx = c.inventory.findIndex((i) => i.uid === item.uid);
    if (idx >= 0) c.inventory[idx] = item;
    for (const s2 of Object.keys(c.equipment) as EquipSlot[]) if (c.equipment[s2]?.uid === item.uid) c.equipment[s2] = item;
  }

  private removeOwned(c: Character, uid: string): void {
    c.inventory = c.inventory.filter((i) => i.uid !== uid);
    for (const s2 of Object.keys(c.equipment) as EquipSlot[]) if (c.equipment[s2]?.uid === uid) delete c.equipment[s2];
  }

  private hasItems(c: Character, list: ReadonlyArray<{ item: string; quantity: number }>): boolean {
    return list.every((m) => c.inventory.filter((i) => i.def === m.item).reduce((n, i) => n + i.quantity, 0) >= m.quantity);
  }

  private takeItems(c: Character, list: ReadonlyArray<{ item: string; quantity: number }>): void {
    for (const m of list) {
      let left = m.quantity;
      for (const i of c.inventory) {
        if (i.def !== m.item || left <= 0) continue;
        const n = Math.min(left, i.quantity);
        i.quantity -= n;
        left -= n;
      }
    }
    c.inventory = c.inventory.filter((i) => i.quantity > 0);
  }

  private nearNpc(c: Character, role: NpcRole): boolean {
    return MOCK_NPCS.some((n) => n.role === role && Math.hypot(n.pos.x - c.pos.x, n.pos.y - c.pos.y) <= NPC.range);
  }

  /** Échoppe visible (démonstration ou joueur), avec ses lignes telles qu'un acheteur les voit. */
  private shopView(id: EntityId): { pos: Vec2; title: string; entries: Array<{ item: ItemInstance; price: number }> } | null {
    if (id === DEMO_VENDOR.id) {
      const entries = DEMO_VENDOR.items.filter((l) => l.item.quantity > 0).map((l) => ({ item: structuredClone(l.item), price: l.price }));
      return entries.length > 0 ? { pos: DEMO_VENDOR.pos, title: DEMO_VENDOR.title, entries } : null;
    }
    const v = this.entities.get(id) as Character | undefined;
    if (!v || v.kind !== "player" || !v.shop) return null;
    const entries = v.shop.entries.flatMap((e) => {
      const item = v.inventory.find((i) => i.uid === e.uid);
      return item ? [{ item: { ...structuredClone(item), quantity: e.quantity }, price: e.price }] : [];
    });
    return { pos: v.pos, title: v.shop.title, entries };
  }

  /** Retire la vente de l'échoppe et paie le vendeur (joueur seulement). */
  private sellFrom(id: EntityId, uid: string, quantity: number, buyer: string): void {
    if (id === DEMO_VENDOR.id) {
      const line = DEMO_VENDOR.items.find((l) => l.item.uid === uid)!;
      line.item.quantity -= quantity;
      return;
    }
    const v = this.entities.get(id) as Character;
    const shop = v.shop!;
    const entry = shop.entries.find((e) => e.uid === uid)!;
    const stack = v.inventory.find((i) => i.uid === uid)!;
    stack.quantity -= quantity;
    v.inventory = v.inventory.filter((i) => i.quantity > 0);
    entry.quantity -= quantity;
    shop.entries = shop.entries.filter((e) => e.quantity > 0);
    v.currency += quantity * entry.price;
    const sale: VendingSale = { buyer, name: stack.name, quantity, price: entry.price, at: this.wall() };
    shop.sales.push(sale);
    shop.earned += quantity * entry.price;
    this.dirtyInventory.add(v.id);
    this.out(v.id, { t: "vend_sold", sale });
    if (shop.entries.length === 0) {
      v.shop = null;
      v.seated = false;
      this.out(v.id, { t: "vend_closed", vendor: v.id, reason: "sold_out" });
    }
  }

  private reject(c: Character, action: ClientMessage["t"], reason: RejectReason): void {
    if (!c.bot) this.out(c.id, { t: "rejected", action, reason });
  }

  // --- Simulation ----------------------------------------------------------------------

  step(): void {
    this.tick++;
    this.time += TICK_MS;
    for (const e of this.entities.values()) {
      if (e.deadUntil !== null) {
        if (this.time >= e.deadUntil) this.respawn(e);
        continue;
      }
      if (e.kind === "player") this.stepPlayer(e as Character);
      else if (e.kind === "monster") this.stepMonster(e as Monster);
    }
    for (const e of this.entities.values()) {
      if (e.kind !== "player") continue;
      const c = e as Character;
      if (c.bot) continue;
      const self = this.selfState(c);
      const json = JSON.stringify(self);
      if (json !== this.lastSelf.get(c.id)) {
        this.lastSelf.set(c.id, json);
        this.out(c.id, { t: "self", self });
      }
      if (this.dirtyInventory.delete(c.id)) this.out(c.id, { t: "inventory", items: structuredClone(c.inventory) });
    }
  }

  /** Instantané si c'est le moment (SNAPSHOT_HZ), pour chaque joueur. */
  snapshotDue(): boolean {
    return this.tick % (SERVER_TICK_HZ / SNAPSHOT_HZ) === 0;
  }

  snapshotEntities(): EntityState[] {
    const round = (v: number) => Math.round(v * 1000) / 1000;
    return [...this.entities.values()].map((e) => {
      const s: EntityState = {
        id: e.id,
        kind: e.kind,
        name: e.name,
        pos: { x: round(e.pos.x), y: round(e.pos.y) },
        facing: round(e.facing),
        hp: e.hp,
        maxHp: e.maxHp,
        level: e.level,
      };
      if (e.kind === "monster") {
        s.monsterType = (e as Monster).type.id;
        s.taggedBy = e.taggedBy ?? null;
        if ((e as Monster).returning) s.evading = true;
      }
      if (e.kind === "player") {
        const c = e as Character;
        s.job = c.job;
        if (c.cast) s.casting = { skill: c.cast.skill, until: this.wallBase + c.cast.until };
        if (c.seated) s.sitting = true;
        if (this.cartSize(c) > 0) s.cart = true;
        if (c.shop) s.vending = c.shop.title;
      }
      return s;
    }).concat(
      MOCK_NPCS.map((n) => ({ id: n.id, kind: "npc" as const, name: n.name, pos: { ...n.pos }, facing: 0, hp: 1, maxHp: 1, level: 0, npcRole: n.role })),
      // Échoppe de démonstration (2.17), tenue hors ligne tant qu'il lui reste quelque chose.
      this.shopView(DEMO_VENDOR.id)
        ? [{ id: DEMO_VENDOR.id, kind: "player" as const, name: DEMO_VENDOR.name, pos: { ...DEMO_VENDOR.pos }, facing: Math.PI / 2, hp: 500, maxHp: 500, level: 34, job: "merchant" as const, sitting: true as const, vending: DEMO_VENDOR.title, offline: true as const }]
        : [],
    );
  }

  private stepPlayer(c: Character): void {
    const q = this.queues.get(c.id);
    const input = q?.shift();
    if (input) {
      this.ackSeq.set(c.id, input.seq);
      if (input.dir.x !== 0 || input.dir.y !== 0) {
        c.path = null;
        c.questAuto = false;
        c.lastManualTick = this.tick;
        c.seated = false;
        c.cast = null;
        this.moveEntity(c, input.dir, PLAYER_SPEED);
      }
    } else if (c.path) {
      this.followPath(c);
    }
    if (c.cast && this.time >= c.cast.until) {
      // Fin d'incantation : la compétence part si la cible vit encore.
      const s = SKILLS.find((k) => k.id === c.cast!.skill);
      const target = this.entities.get(c.cast.target);
      c.cast = null;
      if (s && target && !this.isDead(target)) this.applySkill(c, s, target);
    }
    const manual = this.tick - c.lastManualTick <= 1 || (q?.length ?? 0) > 0;
    // Bouton de soutien : un renfort de la file à chaque délai après lancer écoulé.
    while (c.supportQueue.length > 0 && !c.cast && c.globalCooldownUntil <= this.wall()) {
      const s = SKILLS.find((k) => k.id === c.supportQueue.shift());
      if (!s || this.learned(c, s.id) === 0 || (c.cooldownsUntil[s.id] ?? 0) > this.wall()) continue;
      this.castSkill(c, s, c);
      break;
    }
    if ((c.auto.enabled || c.questAuto) && !manual && !c.path && !c.cast) this.autoCombat(c);
    this.regen(c);
    this.tickPotionHeal(c);
  }

  private moveEntity(e: Entity, dir: Vec2, speed: number): void {
    e.pos = stepMovement(this.zone, e.pos, dir, TICK_SECONDS, speed);
    if (dir.x !== 0 || dir.y !== 0) e.facing = Math.atan2(dir.y, dir.x);
  }

  private followPath(c: Character): void {
    const path = c.path!;
    const next = path[0];
    if (!next) {
      c.path = null;
      return;
    }
    const dx = next.x - c.pos.x;
    const dy = next.y - c.pos.y;
    const dist = Math.hypot(dx, dy);
    const step = PLAYER_SPEED * TICK_SECONDS;
    if (dist <= step) {
      c.pos = { ...next };
      path.shift();
      if (path.length === 0) c.path = null;
    } else {
      this.moveEntity(c, { x: dx, y: dy }, PLAYER_SPEED);
    }
  }

  // --- Combat automatique ---------------------------------------------------------

  /** Monstre de la quête en cours (la première pas encore finie). */
  private questHunt(c: Character): string | null {
    return c.quests.find((q) => !q.claimed && q.kills < q.target)?.monsterType ?? null;
  }

  private allowedTarget(c: Character, m: Monster | undefined): m is Monster {
    if (!m || m.kind !== "monster" || this.isDead(m) || m.returning) return false;
    if (m.taggedBy && m.taggedBy !== c.id) return false;
    const hunted = c.questAuto ? this.questHunt(c) : null;
    if (hunted) return m.type.id === hunted;
    const t = c.auto.config.targets;
    return t === "all" || t.includes(m.type.id);
  }

  private pickAutoTarget(c: Character): Monster | null {
    const focus = c.focus ? (this.entities.get(c.focus) as Monster | undefined) : undefined;
    // Le focus prime sur la sélection de types (cible prioritaire explicite du joueur).
    if (focus && focus.kind === "monster" && !this.isDead(focus) && dist(c.pos, focus.pos) < AUTO_SEARCH_RADIUS) return focus;
    const current = c.autoTarget ? (this.entities.get(c.autoTarget) as Monster | undefined) : undefined;
    if (this.allowedTarget(c, current)) return current;
    let best: Monster | null = null;
    let bestD = AUTO_SEARCH_RADIUS;
    for (const e of this.entities.values()) {
      if (e.kind !== "monster") continue;
      const m = e as Monster;
      // Monstres qui nous poursuivent d'abord (légère préférence), puis le plus proche.
      const d = dist(c.pos, m.pos) - (m.aggro === c.id ? 4 : 0);
      if (d < bestD && this.allowedTarget(c, m)) {
        best = m;
        bestD = d;
      }
    }
    return best;
  }

  private autoCombat(c: Character): void {
    // Repos (Ragnarok) : hors combat, sous `restBelowPct`, s'asseoir jusqu'à tous les PV.
    const rest = c.auto.config.restBelowPct;
    if (!this.inCombat(c) && ((c.seated && c.hp < c.maxHp) || (rest !== null && (c.hp / c.maxHp) * 100 < rest))) {
      c.seated = true;
      c.autoTarget = null;
      return;
    }
    const target = this.pickAutoTarget(c);
    c.autoTarget = target?.id ?? null;
    this.autoPotion(c);
    // Liste de soutien : un renfort qui manque est relancé, même sans cible.
    for (const id of c.auto.config.supportOrder) {
      const s = SKILLS.find((k) => k.id === id);
      if (!s || this.learned(c, id) === 0 || (c.cooldownsUntil[id] ?? 0) > this.wall() || c.globalCooldownUntil > this.wall()) continue;
      if (c.buffs.some((b) => b.skill === id && b.until > this.wall())) continue;
      this.castSkill(c, s, c);
      return;
    }
    if (!target) return;
    const order = c.auto.config.skillOrder
      .map((id) => SKILLS.find((s) => s.id === id))
      .filter((s): s is SkillDef => !!s && usableBy(s, c.job) && this.learned(c, s.id) > 0)
      .slice(0, AUTO_SKILL_SLOTS)
      .concat(SKILLS.filter((s) => s.basic));
    // Première compétence prête et applicable.
    for (const s of order) {
      if ((c.cooldownsUntil[s.id] ?? 0) > this.wall()) continue;
      if (s.target === "self" || s.target === "ally") {
        if (c.hp / c.maxHp < 0.6 && this.inCombat(c)) {
          this.castSkill(c, s, c);
          return;
        }
        continue;
      }
      if (dist(c.pos, target.pos) <= this.lv(c, s).range) {
        this.castSkill(c, s, target);
        return;
      }
    }
    // Rien à portée : on s'approche jusqu'à la portée de la plus courte compétence offensive.
    const enemySkills = order.filter((s) => s.target === "enemy");
    if (enemySkills.length === 0) return;
    const range = Math.min(...enemySkills.map((s) => this.lv(c, s).range));
    if (dist(c.pos, target.pos) > range * 0.9) {
      const dir = { x: target.pos.x - c.pos.x, y: target.pos.y - c.pos.y };
      const before = c.pos;
      this.moveEntity(c, dir, PLAYER_SPEED);
      if (before.x === c.pos.x && before.y === c.pos.y) {
        // Bloqué par un obstacle : on contourne par un chemin.
        const path = this.findPath(c.pos, target.pos);
        if (path && path[0]) this.moveEntity(c, { x: path[0].x - c.pos.x, y: path[0].y - c.pos.y }, PLAYER_SPEED);
      }
    }
  }

  private autoPotion(c: Character): void {
    const pct = c.auto.config.potionBelowPct;
    if (pct === null || this.time < c.potionReadyAt || c.potionHeal || (c.hp / c.maxHp) * 100 >= pct) return;
    const potion = c.inventory.find((i) => i.def === POTION.def);
    if (potion) this.drinkPotion(c, potion);
  }

  private drinkPotion(c: Character, potion: ItemInstance): void {
    potion.quantity--;
    if (potion.quantity <= 0) c.inventory.splice(c.inventory.indexOf(potion), 1);
    this.dirtyInventory.add(c.id);
    c.potionReadyAt = this.time + POTION.cooldownMs;
    // Soin étalé sur POTION.healMs, un soin par EFFECT_TICK_MS, comme le vrai serveur (contrat 2.15).
    const ticks = Math.round(POTION.healMs / EFFECT_TICK_MS);
    const total = Math.round(c.maxHp * POTION.healPct);
    c.potionHeal = { until: this.time + POTION.healMs, nextAt: this.time + EFFECT_TICK_MS, perTick: total / ticks, carry: 0, ticksLeft: ticks };
  }

  /** Soin de potion en cours : un intervalle écoulé = un soin ; la mort l'arrête. */
  private tickPotionHeal(c: Character): void {
    const h = c.potionHeal;
    if (!h) return;
    if (this.isDead(c)) {
      c.potionHeal = null;
      return;
    }
    while (h.ticksLeft > 0 && this.time >= h.nextAt) {
      h.ticksLeft--;
      h.nextAt += EFFECT_TICK_MS;
      const due = h.perTick + h.carry;
      const amount = h.ticksLeft === 0 ? Math.round(due) : Math.floor(due);
      h.carry = due - amount;
      if (amount > 0) this.healEntity(c, c, amount, POTION.def);
    }
    if (h.ticksLeft === 0) c.potionHeal = null;
  }

  private inCombat(c: Character): boolean {
    return this.time - c.lastHitAt < REGEN_DELAY_MS || c.autoTarget !== null;
  }

  // --- Compétences ---------------------------------------------------------------------

  private manualSkill(c: Character, skillId: string, targetId: EntityId | null): void {
    const s = SKILLS.find((k) => k.id === skillId);
    if (!s || !usableBy(s, c.job)) return this.reject(c, "use_skill", "not_unlocked");
    if (this.isDead(c)) return this.reject(c, "use_skill", "dead");
    if (this.learned(c, s.id) === 0 || s.target === "passive") return this.reject(c, "use_skill", "not_unlocked");
    if (!s.basic && !c.auto.config.skillOrder.includes(s.id) && !c.auto.config.supportOrder.includes(s.id)) {
      return this.reject(c, "use_skill", "not_on_bar");
    }
    if ((c.cooldownsUntil[s.id] ?? 0) > this.wall() || c.globalCooldownUntil > this.wall()) return this.reject(c, "use_skill", "cooldown");
    let target: Entity | undefined;
    if (s.target === "self") target = c;
    else if (s.target === "ally") target = targetId ? this.entities.get(targetId) : c;
    else if (targetId) target = this.entities.get(targetId);
    else {
      // Contrat 2.1 : cible de l'auto-combat, à défaut le monstre autorisé le plus proche à portée.
      const auto = c.autoTarget ? this.entities.get(c.autoTarget) : undefined;
      target = auto && !this.isDead(auto) ? auto : this.nearestAllowed(c, this.lv(c, s).range);
    }
    if (!target || this.isDead(target)) return this.reject(c, "use_skill", "invalid_target");
    if (target.kind === "monster" && (target as Monster).returning) return this.reject(c, "use_skill", "invalid_target");
    if (s.target === "enemy" && target.kind !== "monster") return this.reject(c, "use_skill", "invalid_target");
    if (s.target === "ally" && target.kind !== "player") return this.reject(c, "use_skill", "invalid_target");
    if (target !== c && dist(c.pos, target.pos) > this.lv(c, s).range + 0.05) return this.reject(c, "use_skill", "out_of_range");
    this.castSkill(c, s, target);
  }

  /** Monstre vivant, autorisé par la sélection et libre, le plus proche à portée. */
  private nearestAllowed(c: Character, range: number): Monster | undefined {
    let best: Monster | undefined;
    let bestDist = Infinity;
    for (const e of this.entities.values()) {
      if (e.kind !== "monster" || this.isDead(e)) continue;
      const m = e as Monster;
      if (m.returning || !this.allowedTarget(c, m) || (m.taggedBy && m.taggedBy !== c.id)) continue;
      const d = dist(c.pos, m.pos);
      if (d <= range && d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    return best;
  }

  private castSkill(c: Character, s: SkillDef, target: Entity): void {
    c.seated = false;
    if (target !== c) c.facing = Math.atan2(target.pos.y - c.pos.y, target.pos.x - c.pos.x);
    // Incantation (contrat 2.7) : durée réduite par la DEX, la compétence part à la fin.
    const castMs = Math.round((this.lv(c, s).castMs * this.derived(c).castPct) / 100);
    if (castMs > 0) {
      c.cast = { skill: s.id, target: target.id, until: this.time + castMs };
      this.out("zone", { t: "event", kind: "cast", source: c.id, target: target.id, skill: s.id, until: this.wallBase + c.cast.until });
      return;
    }
    this.applySkill(c, s, target);
  }

  private applySkill(c: Character, s: SkillDef, target: Entity): void {
    // Recharges publiées en temps serveur (horloge murale), comparées au même temps ici.
    // Attaque normale : au rythme de l'ASPD, sans recharge globale.
    c.cooldownsUntil[s.id] = this.wall() + (s.basic ? this.derived(c).attackDelayMs : this.lv(c, s).cooldownMs);
    if (!s.basic) c.globalCooldownUntil = this.wall() + GLOBAL_COOLDOWN_MS;
    this.out("zone", { t: "event", kind: "skill", source: c.id, target: target.id, skill: s.id });
    const stats = this.stats(c);
    if (s.effect.buff) {
      const b = s.effect.buff;
      const who = target.kind === "player" ? (target as Character) : c;
      who.buffs = who.buffs.filter((x) => x.skill !== s.id && x.until > this.wall());
      who.buffs.push({ skill: s.id, stat: b.stat, amount: b.amount + this.learned(c, s.id) - 1, until: this.wall() + b.durationMs });
      return;
    }
    if (s.effect.heal) {
      this.healEntity(c, target, Math.round(stats.heal * s.effect.heal + 5));
      return;
    }
    const base = s.effect.scales === "power" ? stats.power : stats.attack;
    const victims = s.effect.area
      ? [...this.entities.values()].filter(
          (e) => e.kind === "monster" && !this.isDead(e) && dist(e.pos, target.pos) <= s.effect.area!,
        )
      : [target];
    for (const v of victims) {
      const m = v as Monster;
      // Attaque normale : raté (HIT contre FLEE) ou critique (CHA), comme dans Ragnarok.
      if (s.basic && s.effect.scales !== "power") {
        const crit = Math.random() * 1000 < stats.crit;
        if (!crit && Math.random() * 100 >= Math.max(5, Math.min(95, 80 + stats.hit - m.flee))) {
          this.out("zone", { t: "event", kind: "miss", target: m.id, source: c.id, skill: s.id });
          continue;
        }
        if (crit) {
          this.damageMonster(c, m, Math.max(1, base), s.id, true);
          continue;
        }
      }
      const amount = Math.max(1, Math.round(base * (s.effect.damage ?? 1) * (0.85 + Math.random() * 0.3) - m.defense));
      this.damageMonster(c, m, amount, s.id);
    }
  }

  private healEntity(source: Entity, target: Entity, amount: number, item?: string): void {
    const real = Math.min(amount, target.maxHp - target.hp);
    target.hp += real;
    this.out("zone", { t: "event", kind: "heal", target: target.id, source: source.id, amount: real, ...(item ? { item } : {}) });
  }

  private damageMonster(c: Character, m: Monster, amount: number, skill: string, crit = false): void {
    if (this.isDead(m)) return;
    m.taggedBy ??= c.id;
    m.aggro ??= c.id;
    m.returning = false;
    m.hp = Math.max(0, m.hp - amount);
    m.lastHitAt = this.time;
    c.lastAttackAt = this.time;
    this.out("zone", { t: "event", kind: "damage", target: m.id, source: c.id, amount, skill, ...(crit ? { crit: true as const } : {}) });
    if (m.hp === 0) this.killMonster(m, c);
  }

  private killMonster(m: Monster, killer: Character): void {
    m.deadUntil = this.time + MONSTER_RESPAWN_MS;
    m.aggro = null;
    this.out("zone", { t: "event", kind: "death", target: m.id, source: killer.id });
    const owner = m.taggedBy ? (this.entities.get(m.taggedBy) as Character | undefined) : undefined;
    if (owner && owner.kind === "player") this.reward(owner, m);
    for (const e of this.entities.values()) {
      if (e.kind === "player" && (e as Character).autoTarget === m.id) (e as Character).autoTarget = null;
    }
  }

  // --- Métiers (contrat 2.11) ------------------------------------------------------------

  private jobLevel(c: Character): number {
    return c.jobs[c.job]?.level ?? 1;
  }

  /** Points d'un arbre : métier − 1 (l'arbre de départ d'une évolution : métier maximal − 1). */
  private treeTotal(c: Character, tree: "base" | "evolution"): number {
    if (tree === "evolution") return isEvolution(c.job) ? this.jobLevel(c) - 1 : 0;
    return (isEvolution(c.job) ? MAX_JOB_LEVEL : this.jobLevel(c)) - 1;
  }

  private spent(levels: Record<string, number>): number {
    return Object.values(levels).reduce((a, b) => a + b, 0);
  }

  /** Niveau appris (l'attaque normale : 1). */
  /** Taille du chariot (2.16) : 10 par niveau de Chariot. */
  cartSize(c: Character): number {
    return 10 * this.learned(c, "pushcart");
  }

  private learned(c: Character, id: string): number {
    if (SKILLS.find((s) => s.id === id)?.basic) return 1;
    return c.skills.base[id] ?? c.skills.evolution[id] ?? 0;
  }

  private lv(c: Character, s: SkillDef) {
    return skillLevel(s, this.learned(c, s.id));
  }

  private addJobXp(c: Character, amount: number): void {
    const p = (c.jobs[c.job] ??= { level: 1, xp: 0 });
    if (p.level >= MAX_JOB_LEVEL) return;
    p.xp += amount;
    while (p.level < MAX_JOB_LEVEL && p.xp >= jobXpToNext(c.job, p.level)) {
      p.xp -= jobXpToNext(c.job, p.level);
      p.level++;
      this.out("zone", { t: "event", kind: "job_level_up", target: c.id, job: c.job, level: p.level });
    }
    if (p.level >= MAX_JOB_LEVEL) p.xp = 0;
  }

  /** Change de build : range le préréglage du build quitté, reprend celui du nouveau (vierge sinon). */
  private switchBuild(c: Character, build: number): void {
    if (build === c.build) return;
    c.presets[c.build] = {
      attributes: { ...c.attributes },
      skills: structuredClone(c.skills),
      skillOrder: [...c.auto.config.skillOrder],
      supportOrder: [...c.auto.config.supportOrder],
    };
    const next = c.presets[build] ?? { attributes: baseAttributes(), skills: { base: {}, evolution: {} }, skillOrder: [], supportOrder: [] };
    c.build = build;
    c.attributes = { ...next.attributes };
    c.skills = structuredClone(next.skills);
    c.auto.config.skillOrder = [...next.skillOrder];
    c.auto.config.supportOrder = [...next.supportOrder];
    c.autoTarget = null;
    this.refreshMaxHp(c);
  }

  private reward(c: Character, m: Monster): void {
    // XP
    if (c.level < MAX_LEVEL) {
      c.xp += Math.round(m.xp * Math.max(0.3, 1 - Math.max(0, c.level - m.level) * 0.15));
      while (c.level < MAX_LEVEL && c.xp >= this.xpToNext(c.level)) {
        c.xp -= this.xpToNext(c.level);
        c.level++;
        this.refreshMaxHp(c);
        c.hp = c.maxHp;
        this.out("zone", { t: "event", kind: "level_up", target: c.id, level: c.level });
      }
      if (c.level >= MAX_LEVEL) c.xp = 0;
    }
    // XP de métier (contrat 2.11) : généreuse dans le factice pour voir les niveaux de métier monter.
    this.addJobXp(c, 10 + m.level * 5);
    this.advanceHunt(c, m);
    if (c.questsTaken) for (const q of c.quests) if (q.monsterType === m.type.id && !q.claimed && q.kills < q.target) q.kills++;
    // Butin individuel.
    const loot: ItemInstance[] = [];
    if (Math.random() < 0.6) loot.push(makeStack(m.type.material.def, m.type.material.name, "material", m.type.material.rarity, 1 + Math.floor(Math.random() * 2)));
    // Équipement : seulement, très rarement, une version à emplacements d'âme (taux grossi dans le factice).
    if (Math.random() < 0.01) {
      const def = EQUIPMENT[Math.floor(Math.random() * EQUIPMENT.length)]!;
      loot.push(makeEquipment(def, { refine: 0, affixes: [], souls: Array.from({ length: Math.max(1, def.slots) }, () => null) }));
    }
    if (Math.random() < 0.03) loot.push(makeStack(m.type.soul.def, m.type.soul.name, "soul", m.type.soul.rarity, 1));
    if (loot.length === 0) return;
    for (const item of loot) this.addItem(c, item);
    this.dirtyInventory.add(c.id);
    if (!c.bot) this.out(c.id, { t: "loot", items: structuredClone(loot), from: m.id });
  }

  /** Paliers de chasse, mêmes règles que le contrat (cycles de plus en plus longs). */
  private advanceHunt(c: Character, m: Monster): void {
    const hunt = mockHunt(m.type);
    const p = (c.hunts[m.type.id] ??= { kills: 0, cycles: 0 });
    p.kills++;
    const len = Math.round(hunt.cycle * hunt.cycleGrowth ** p.cycles);
    for (const tier of hunt.tiers) {
      if (Math.round(len * tier.at) !== p.kills) continue;
      const msg: Extract<ServerMessage, { t: "hunt_reward" }> = { t: "hunt_reward", monsterType: m.type.id, kills: p.kills, items: [] };
      const r = tier.reward;
      if (r.kind === "currency") {
        c.currency += r.amount;
        msg.currency = r.amount;
      } else if (r.kind === "huntCurrency") {
        c.huntCurrency += r.amount;
        msg.huntCurrency = r.amount;
      } else {
        const item = makeStack(r.item, r.name, r.item === ALLOY.def ? "material" : "soul", r.rarity, r.quantity);
        this.addItem(c, item);
        this.dirtyInventory.add(c.id);
        msg.items = [item];
      }
      if (!c.bot) this.out(c.id, msg);
    }
    if (p.kills >= len) {
      p.kills = 0;
      p.cycles++;
    }
  }

  private addItem(c: Character, item: ItemInstance): void {
    if (item.kind !== "equipment") {
      const stack = c.inventory.find((i) => i.def === item.def);
      if (stack) {
        stack.quantity += item.quantity;
        return;
      }
    }
    c.inventory.push(structuredClone(item));
  }

  private refreshMaxHp(c: Character): void {
    const ratio = c.maxHp > 0 ? c.hp / c.maxHp : 1;
    c.maxHp = this.stats(c).maxHp;
    c.hp = Math.max(1, Math.min(c.maxHp, Math.round(c.maxHp * ratio)));
  }

  /** Régénération de Ragnarok : VIT/5 + PV max/200 toutes les 6 s debout, 3 s assis. */
  private regen(c: Character): void {
    if (c.hp >= c.maxHp || this.time < c.nextRegenAt) return;
    c.nextRegenAt = this.time + (c.seated ? REGEN.sittingIntervalMs : REGEN.intervalMs);
    const vit = this.totalAttributes(c).vit;
    c.hp = Math.min(c.maxHp, c.hp + Math.max(1, Math.floor(vit / 5 + c.maxHp / 200)));
  }

  // --- Monstres ---------------------------------------------------------------------------

  private spawnMonster(type: MonsterType): void {
    const level = type.minLevel + Math.floor(Math.random() * (type.maxLevel - type.minLevel + 1));
    const st = monsterStats(level);
    const pos = this.freeSpot(type.area, type.area.r);
    const m: Monster = {
      id: `m${this.nextId++}`,
      kind: "monster",
      name: type.name,
      pos,
      facing: 0,
      hp: st.maxHp,
      maxHp: st.maxHp,
      level,
      taggedBy: null,
      spawn: { ...pos },
      deadUntil: null,
      lastHitAt: -Infinity,
      type,
      attack: st.attack,
      flee: st.flee,
      defense: st.defense,
      xp: st.xp,
      wanderDir: { x: 0, y: 0 },
      wanderUntil: 0,
      aggro: null,
      nextAttackAt: 0,
      returning: false,
    };
    this.entities.set(m.id, m);
  }

  private stepMonster(m: Monster): void {
    const prey = m.aggro ? (this.entities.get(m.aggro) as Character | undefined) : undefined;
    if (m.aggro && (!prey || this.isDead(prey) || dist(m.pos, m.spawn) > LEASH_DISTANCE)) {
      // Abandon : retour au point d'apparition, PV rendus, plus attribué.
      m.aggro = null;
      m.returning = true;
    }
    if (m.returning) {
      this.moveEntity(m, { x: m.spawn.x - m.pos.x, y: m.spawn.y - m.pos.y }, MONSTER_CHASE_SPEED);
      if (dist(m.pos, m.spawn) < 0.5) {
        m.returning = false;
        m.hp = m.maxHp;
        m.taggedBy = null;
      }
      return;
    }
    if (prey && m.aggro) {
      const d = dist(m.pos, prey.pos);
      if (d > MONSTER_ATTACK_RANGE * 0.9) this.moveEntity(m, { x: prey.pos.x - m.pos.x, y: prey.pos.y - m.pos.y }, MONSTER_CHASE_SPEED);
      else if (this.time >= m.nextAttackAt) {
        m.nextAttackAt = this.time + MONSTER_ATTACK_MS;
        m.facing = Math.atan2(prey.pos.y - m.pos.y, prey.pos.x - m.pos.x);
        // Esquive : FLEE du joueur contre la précision du monstre (niveau), esquive parfaite (CHA).
        const d = this.derived(prey);
        const perfect = Math.random() * 1000 < d.perfectDodge;
        if (perfect || Math.random() * 100 >= Math.max(5, Math.min(95, 80 + m.level * 2 - d.flee))) {
          this.out("zone", { t: "event", kind: "miss", target: prey.id, source: m.id, ...(perfect ? { perfect: true as const } : {}) });
          return;
        }
        const def = this.stats(prey).defense;
        const amount = Math.max(1, Math.round(m.attack * (0.8 + Math.random() * 0.4) - def * 0.5));
        prey.hp = Math.max(0, prey.hp - amount);
        prey.lastHitAt = this.time;
        prey.seated = false;
        this.out("zone", { t: "event", kind: "damage", target: prey.id, source: m.id, amount });
        if (prey.hp === 0) {
          prey.deadUntil = this.time + PLAYER_RESPAWN_MS;
          prey.path = null;
          prey.autoTarget = null;
          this.out("zone", { t: "event", kind: "death", target: prey.id, source: m.id });
        }
      }
      return;
    }
    // Errance paisible.
    if (this.time >= m.wanderUntil) {
      const a = Math.random() * Math.PI * 2;
      m.wanderDir = Math.random() < 0.5 || dist(m.pos, m.spawn) > 4 ? { x: m.spawn.x - m.pos.x, y: m.spawn.y - m.pos.y } : { x: Math.cos(a), y: Math.sin(a) };
      if (Math.random() < 0.4) m.wanderDir = { x: 0, y: 0 };
      m.wanderUntil = this.time + 1000 + Math.random() * 3000;
    }
    const before = m.pos;
    this.moveEntity(m, m.wanderDir, MONSTER_SPEED);
    if (before.x === m.pos.x && before.y === m.pos.y) m.wanderUntil = this.time;
  }

  private respawn(e: Entity): void {
    e.deadUntil = null;
    e.hp = e.maxHp;
    e.lastHitAt = -Infinity;
    if (e.kind === "monster") {
      const m = e as Monster;
      m.taggedBy = null;
      m.aggro = null;
      m.returning = false;
      m.pos = this.freeSpot(m.type.area, m.type.area.r);
      m.spawn = { ...m.pos };
    } else {
      e.pos = this.freeSpot(SPAWN, 3);
    }
    this.out("zone", { t: "event", kind: "respawn", target: e.id });
  }

  // --- Outils ---------------------------------------------------------------------------------

  isDead(e: Entity): boolean {
    return e.deadUntil !== null || e.hp <= 0;
  }

  freeSpot(near: Vec2, spread: number): Vec2 {
    for (let i = 0; i < 300; i++) {
      const p = { x: near.x + (Math.random() - 0.5) * 2 * spread, y: near.y + (Math.random() - 0.5) * 2 * spread };
      if (!collides(this.zone, p)) return p;
    }
    return { ...SPAWN };
  }

  /** Chemin (centres de tuiles) par parcours en largeur, 8 directions sans couper les coins. */
  findPath(from: Vec2, to: Vec2): Vec2[] | null {
    const z = this.zone;
    const sx = Math.floor(from.x);
    const sy = Math.floor(from.y);
    const tx = Math.floor(to.x);
    const ty = Math.floor(to.y);
    if (isBlockedTile(z, tx, ty)) return null;
    const key = (x: number, y: number) => y * z.width + x;
    const prev = new Map<number, number>([[key(sx, sy), -1]]);
    const queue: [number, number][] = [[sx, sy]];
    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
    ] as const;
    let found = false;
    while (queue.length > 0) {
      const [x, y] = queue.shift()!;
      if (x === tx && y === ty) {
        found = true;
        break;
      }
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (isBlockedTile(z, nx, ny) || prev.has(key(nx, ny))) continue;
        if (dx !== 0 && dy !== 0 && (isBlockedTile(z, x + dx, y) || isBlockedTile(z, x, y + dy))) continue;
        prev.set(key(nx, ny), key(x, y));
        queue.push([nx, ny]);
      }
    }
    if (!found) return null;
    const path: Vec2[] = [];
    let k = key(tx, ty);
    while (k !== key(sx, sy)) {
      path.push({ x: (k % z.width) + 0.5, y: Math.floor(k / z.width) + 0.5 });
      k = prev.get(k)!;
    }
    path.reverse();
    // Dernier point : la position exacte demandée si elle est libre.
    if (path.length > 0 && !collides(z, to)) path[path.length - 1] = { x: to.x, y: to.y };
    if (path.length === 0 && !collides(z, to)) path.push({ x: to.x, y: to.y });
    return path;
  }
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
