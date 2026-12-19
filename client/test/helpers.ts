import type { EntityState, EquipInfo, HuntInfo, ItemInstance, SelfState, ServerMessage, SkillInfo, ZoneInfo } from "../../shared/protocol";
import { JOBS, PROTOCOL_VERSION } from "../../shared/protocol";

/** Paliers de chasse de test : cycle de 20 victoires, +25 % par cycle. */
export const HUNT: HuntInfo = {
  cycle: 20,
  cycleGrowth: 1.25,
  tiers: [
    { at: 0.25, reward: { kind: "item", item: "alloy", name: "Alliage", rarity: "rare", quantity: 1 } },
    { at: 0.5, reward: { kind: "currency", amount: 70 } },
    { at: 0.75, reward: { kind: "huntCurrency", amount: 4 } },
    { at: 1, reward: { kind: "item", item: "soul_imp", name: "Âme de lutin", rarity: "rare", quantity: 1 } },
  ],
};

/** Zone ouverte entourée de murs, avec des obstacles optionnels. */
export function openZone(width = 20, height = 20, walls: [number, number][] = []): ZoneInfo {
  const tiles: number[][] = [];
  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    for (let x = 0; x < width; x++) {
      row.push(x === 0 || y === 0 || x === width - 1 || y === height - 1 ? 1 : 0);
    }
    tiles.push(row);
  }
  for (const [x, y] of walls) tiles[y]![x] = 1;
  return { id: "test", name: "Test", width, height, tiles, monsterTypes: [{ id: "imp", name: "Lutin", minLevel: 1, maxLevel: 2, level: 1, element: "dark", elementLevel: 1, race: "demon", size: "small", aggressive: false, assist: false, immobile: false, boss: false, mvp: false, escort: false, hunt: HUNT }], bosses: [] };
}

export function entity(id: string, x: number, y: number, extra: Partial<EntityState> = {}): EntityState {
  return { id, kind: "player", name: id, pos: { x, y }, facing: 0, hp: 100, maxHp: 100, level: 1, ...extra };
}

export function monster(id: string, x: number, y: number, type = "imp", extra: Partial<EntityState> = {}): EntityState {
  return entity(id, x, y, { kind: "monster", name: `Monstre ${type}`, monsterType: type, taggedBy: null, ...extra });
}

/** Compétence de test à un niveau (contrat 2.11 : données par niveau). */
function skill(id: string, name: string, tree: SkillInfo["tree"], target: SkillInfo["target"], range: number, cooldownMs: number, extra: Partial<SkillInfo> = {}): SkillInfo {
  return { id, name, tree, target, maxLevel: 5, requires: [], levels: [{ description: "", range, cooldownMs, castMs: 0, afterCastMs: 500 }], ...extra };
}

export const SKILLS: SkillInfo[] = [
  skill("strike", "Frappe", null, "enemy", 1.5, 0, { basic: true, maxLevel: 1 }),
  skill("bash", "Coup de bouclier", "guardian", "enemy", 1.5, 5000),
  skill("oak", "Endurance", "guardian", "self", 0, 15000),
  skill("arrow", "Flèche", "archer", "enemy", 6, 1000),
  skill("mend", "Soin", "support", "ally", 5, 3000),
  skill("thunder", "Marteau", "thunder", "enemy", 1.5, 6000),
  skill("mastery", "Maîtrise", "guardian", "passive", 0, 0),
];

export function selfState(extra: Partial<SelfState> = {}): SelfState {
  return {
    level: 1,
    xp: 0,
    xpToNext: 25,
    currency: 0,
    huntCurrency: 0,
    bonus: { remainingMs: 3_600_000, active: false, resetAt: 0 },
    inventorySize: 100,
    cartSize: 0,
    job: "guardian",
    jobLevel: 10,
    jobXp: 0,
    jobXpToNext: 100,
    build: 0,
    jobs: { guardian: 10 },
    skills: { base: { levels: { bash: 1, oak: 1, mastery: 2 }, points: 5 }, evolution: null },
    questsTaken: false,
    questAuto: false,
    attributes: { str: 1, agi: 1, vit: 1, int: 1, dex: 1, luk: 1 },
    attributeBonus: { str: 0, agi: 0, vit: 0, int: 0, dex: 0, luk: 0 },
    derived: {
      maxHp: 100,
      atk: 10,
      weaponAtk: 15,
      matkMin: 1,
      matkMax: 1,
      def: 3,
      defSoft: 1,
      mdef: 0,
      mdefSoft: 1,
      hit: 2,
      flee: 2,
      perfectDodge: 11,
      crit: 13,
      aspd: 150,
      attackDelayMs: 1000,
      castPct: 99,
      delayPct: 0,
      moveSpeedPct: 0,
      damageReductionPct: 0,
      rangedReductionPct: 0,
      reflectPct: 0,
      blockPct: 0,
    },
    unspentPoints: 0,
    casting: null,
    sitting: false,
    autoCombat: { enabled: false, config: { skillOrder: ["bash", "oak"], supportOrder: [], targets: "all", potionBelowPct: null, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" }, target: null },
    equipment: {},
    wornElsewhere: [],
    cooldownsUntil: {},
    globalCooldownUntil: 0,
    itemCooldownUntil: 0,
    buffs: [],
    hots: [],
    inCombat: false,
    hunts: {},
    quests: [],
    questsResetAt: 0,
    ...extra,
  };
}

export function item(uid: string, extra: Partial<ItemInstance> = {}): ItemInstance {
  return { uid, def: `def-${uid}`, name: uid, kind: "material", rarity: "common", quantity: 1, value: 10, ...extra };
}

/** Équipement de test (contrat 2.9) : emplacements, bonus total, sans raffinage ni affixe par défaut. */
export function gear(uid: string, locations: EquipInfo["locations"], total: EquipInfo["total"], extra: Partial<EquipInfo> = {}, item_: Partial<ItemInstance> = {}): ItemInstance {
  return item(uid, {
    kind: "equipment",
    value: 100,
    equip: {
      locations,
      jobs: [...JOBS],
      minLevel: 1,
      tier: 1,
      bonus: {},
      refine: 0,
      affixes: [],
      souls: [],
      total,
      affixCost: { currency: 20, materials: [{ item: "mat", name: "Matériau", quantity: 2 }] },
      ...extra,
    },
    ...item_,
  });
}

export function welcome(extra: Partial<Extract<ServerMessage, { t: "welcome" }>> = {}): ServerMessage {
  return {
    t: "welcome",
    protocol: PROTOCOL_VERSION,
    you: "me",
    token: "tok",
    zone: openZone(),
    skills: SKILLS,
    self: selfState(),
    inventory: [],
    inventorySize: 100,
    cart: [],
    homunSkills: [],
    referenceBuilds: [],
    rift: null,
    shop: [],
    storage: [],
    storageSize: 100,
    recipes: [],
    ...extra,
  };
}

export function snapshot(tick: number, entities: EntityState[], ackSeq = 0, serverTime = 1_000_000 + tick * 50): ServerMessage {
  return { t: "snapshot", tick, serverTime, ackSeq, entities };
}
