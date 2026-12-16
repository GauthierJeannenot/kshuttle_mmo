import type { EntityState, EquipInfo, HuntInfo, ItemInstance, SelfState, ServerMessage, SkillInfo, ZoneInfo } from "../../shared/protocol";
import { PROTOCOL_VERSION } from "../../shared/protocol";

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
  return { id: "test", name: "Test", width, height, tiles, monsterTypes: [{ id: "imp", name: "Lutin", minLevel: 1, maxLevel: 2, level: 1, element: "dark", elementLevel: 1, race: "demon", size: "small", aggressive: false, assist: false, immobile: false, boss: false, hunt: HUNT }] };
}

export function entity(id: string, x: number, y: number, extra: Partial<EntityState> = {}): EntityState {
  return { id, kind: "player", name: id, pos: { x, y }, facing: 0, hp: 100, maxHp: 100, level: 1, ...extra };
}

export function monster(id: string, x: number, y: number, type = "imp", extra: Partial<EntityState> = {}): EntityState {
  return entity(id, x, y, { kind: "monster", name: `Monstre ${type}`, monsterType: type, taggedBy: null, ...extra });
}

export const SKILLS: SkillInfo[] = [
  { id: "strike", name: "Frappe", role: "guardian", build: null, unlockLevel: 1, range: 1.5, cooldownMs: 1000, target: "enemy", castMs: 0, basic: true, description: "" },
  { id: "bash", name: "Coup de bouclier", role: "guardian", build: "bulwark", unlockLevel: 1, range: 1.5, cooldownMs: 5000, target: "enemy", castMs: 0, description: "" },
  { id: "oak", name: "Endurance", role: "guardian", build: null, unlockLevel: 3, range: 0, cooldownMs: 15000, target: "self", castMs: 0, description: "" },
  { id: "arrow", name: "Flèche", role: "striker", build: null, unlockLevel: 1, range: 6, cooldownMs: 1000, target: "enemy", castMs: 0, description: "" },
  { id: "mend", name: "Soin", role: "support", build: null, unlockLevel: 1, range: 5, cooldownMs: 3000, target: "ally", castMs: 0, description: "" },
  { id: "thunder", name: "Marteau", role: "guardian", build: "thunder", unlockLevel: 1, range: 1.5, cooldownMs: 6000, target: "enemy", castMs: 0, description: "" },
];

export function selfState(extra: Partial<SelfState> = {}): SelfState {
  return {
    level: 1,
    xp: 0,
    xpToNext: 25,
    currency: 0,
    huntCurrency: 0,
    role: "guardian",
    build: "bulwark",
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
    },
    unspentPoints: 0,
    casting: null,
    sitting: false,
    autoCombat: { enabled: false, config: { skillOrder: ["strike", "bash"], targets: "all", potionBelowPct: null, restBelowPct: 50 }, target: null },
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
      builds: ["bulwark", "thunder", "hunter", "runecaster", "volva", "valkyrie"],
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
