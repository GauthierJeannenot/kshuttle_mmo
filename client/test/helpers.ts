import type { EntityState, HuntInfo, ItemInstance, SelfState, ServerMessage, SkillInfo, ZoneInfo } from "../../shared/protocol";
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
  { id: "strike", name: "Frappe", role: "guardian", build: null, unlockLevel: 1, range: 1.5, cooldownMs: 1000, target: "enemy", description: "" },
  { id: "bash", name: "Coup de bouclier", role: "guardian", build: "bulwark", unlockLevel: 1, range: 1.5, cooldownMs: 5000, target: "enemy", description: "" },
  { id: "oak", name: "Endurance", role: "guardian", build: null, unlockLevel: 3, range: 0, cooldownMs: 15000, target: "self", description: "" },
  { id: "arrow", name: "Flèche", role: "striker", build: null, unlockLevel: 1, range: 6, cooldownMs: 1000, target: "enemy", description: "" },
  { id: "mend", name: "Soin", role: "support", build: null, unlockLevel: 1, range: 5, cooldownMs: 3000, target: "ally", description: "" },
  { id: "thunder", name: "Marteau", role: "guardian", build: "thunder", unlockLevel: 1, range: 1.5, cooldownMs: 6000, target: "enemy", description: "" },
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
    stats: { maxHp: 100, attack: 10, defense: 3, power: 5, heal: 5 },
    assigned: { maxHp: 0, attack: 0, defense: 0, power: 0, heal: 0 },
    unspentPoints: 0,
    autoCombat: { enabled: false, config: { skillOrder: ["strike", "bash"], targets: "all", potionBelowPct: null }, target: null },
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
  return { uid, def: `def-${uid}`, name: uid, kind: "material", rarity: "common", quantity: 1, ...extra };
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
    pointValues: { maxHp: 8, attack: 1, defense: 1, power: 1, heal: 1 },
    inventorySize: 100,
    shop: [],
    storage: [],
    storageSize: 100,
    ...extra,
  };
}

export function snapshot(tick: number, entities: EntityState[], ackSeq = 0, serverTime = 1_000_000 + tick * 50): ServerMessage {
  return { t: "snapshot", tick, serverTime, ackSeq, entities };
}
