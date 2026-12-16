/**
 * Données persistantes d'un personnage et règles pures qui s'y appliquent :
 * statistiques dérivées, XP et niveaux, points d'attributs, inventaire, équipement.
 *
 * Aucune dépendance au réseau ni à la simulation : tout est testable directement.
 */

import { randomUUID } from "node:crypto";
import type {
  AutoCombatConfig,
  Build,
  EquipSlot,
  HuntProgress,
  ItemDefId,
  ItemInstance,
  MonsterTypeId,
  Rarity,
  SkillId,
  StatName,
  Vec2,
} from "../../shared/protocol.ts";
import { config } from "./config.ts";
import { BONUS_STAT_SCALE, consumableDescription, EQUIPMENT_BONUS, isStackable, ITEMS_BY_ID } from "./content/items.ts";
import { BUILDS, buildStats, MAX_LEVEL, POINTS_PER_LEVEL, STAT_NAMES, STAT_PER_POINT, xpToNext } from "./content/progression.ts";

export const EQUIP_SLOTS: readonly EquipSlot[] = ["weapon", "head", "body", "hands", "feet", "accessory"];

/** Tout ce qui est sauvegardé d'un personnage (hors identité et jeton). */
export interface CharacterData {
  zone: string;
  pos: Vec2;
  hp: number;
  level: number;
  xp: number;
  /** Build actif. `allocated`, `unspentPoints`, `equipment` et `autoCombat.config.skillOrder` sont les siens. */
  build: Build;
  /** Points d'attributs répartis du build actif, par statistique. */
  allocated: Record<StatName, number>;
  unspentPoints: number;
  currency: number;
  huntCurrency: number;
  autoCombat: { enabled: boolean; config: AutoCombatConfig };
  /** Objets portés par aucun build. */
  inventory: ItemInstance[];
  /** Équipement du build actif. */
  equipment: Partial<Record<EquipSlot, ItemInstance>>;
  /**
   * Préréglages des builds. Celui du build actif n'est à jour qu'après `syncActivePreset` :
   * les champs actifs ci-dessus font foi pour lui.
   */
  presets: Record<Build, BuildPreset>;
  /** Objets portés par au moins un build inactif et pas par le build actif. */
  wardrobe: ItemInstance[];
  /** Paliers de chasse : progression par type de monstre. */
  hunts: Record<MonsterTypeId, HuntProgress>;
  /** Coffre (ouvert auprès du gardien, en ville). */
  storage: ItemInstance[];
  /** Quêtes journalières du jour `day` (voir `quests.ts`). */
  quests: StoredQuests;
}

/** Quête journalière telle que sauvegardée ; la récompense se recalcule (`quests.ts`). */
export interface StoredQuest {
  id: string;
  monsterType: MonsterTypeId;
  kills: number;
  claimed: boolean;
  /** Niveau du joueur quand la quête a été donnée (fixe la récompense en monnaie). */
  level: number;
}

export interface StoredQuests {
  /** Jour des quêtes, `AAAA-MM-JJ` à l'heure de Paris ; `""` = aucune encore. */
  day: string;
  list: StoredQuest[];
  /** Quêtes prises auprès de la messagère : les victoires ne comptent qu'ensuite. */
  taken: boolean;
  /** Automatisation des quêtes en cours (coupée par toute action active du joueur). */
  auto: boolean;
}

/** Préréglage d'un build : sa répartition, son ordre de compétences et son équipement (par uid). */
export interface BuildPreset {
  allocated: Record<StatName, number>;
  unspentPoints: number;
  skillOrder: SkillId[];
  equipment: Partial<Record<EquipSlot, string>>;
}

/** Préréglage vierge d'un build à un niveau : tous ses points à répartir. */
export function freshPreset(level: number, equipment: Partial<Record<EquipSlot, string>> = {}): BuildPreset {
  return { allocated: emptyStats(), unspentPoints: (level - 1) * POINTS_PER_LEVEL, skillOrder: [], equipment: { ...equipment } };
}

export function emptyStats(): Record<StatName, number> {
  return { maxHp: 0, attack: 0, defense: 0, power: 0, heal: 0 };
}

export function defaultAutoConfig(): AutoCombatConfig {
  return { skillOrder: [], targets: "all", potionBelowPct: null };
}

/** Données d'un nouveau personnage. */
export function newCharacterData(zone: string, pos: Vec2, build: Build): CharacterData {
  const data: CharacterData = {
    zone,
    pos: { ...pos },
    hp: 0,
    level: 1,
    xp: 0,
    build,
    allocated: emptyStats(),
    unspentPoints: 0,
    currency: 0,
    huntCurrency: 0,
    autoCombat: { enabled: false, config: defaultAutoConfig() },
    inventory: [],
    equipment: {},
    presets: Object.fromEntries(BUILDS.map((b) => [b, freshPreset(1)])) as Record<Build, BuildPreset>,
    wardrobe: [],
    hunts: {},
    storage: [],
    quests: { day: "", list: [], taken: false, auto: false },
  };
  data.hp = computeStats(data).maxHp;
  return data;
}

/** Statistiques dérivées : build et niveau, plus points répartis, plus équipement. */
export function computeStats(c: Pick<CharacterData, "build" | "level" | "allocated" | "equipment">): Record<StatName, number> {
  const out = buildStats(c.build, c.level);
  for (const s of STAT_NAMES) out[s] += c.allocated[s] * STAT_PER_POINT[s];
  for (const item of Object.values(c.equipment)) {
    if (!item?.stats) continue;
    for (const s of STAT_NAMES) out[s] += item.stats[s] ?? 0;
  }
  return out;
}

// ---------------------------------------------------------------------------
// XP et niveaux
// ---------------------------------------------------------------------------

/** Ajoute de l'XP ; renvoie les niveaux atteints (vide si aucun). */
export function addXp(c: CharacterData, amount: number): number[] {
  const reached: number[] = [];
  if (c.level >= MAX_LEVEL) return reached;
  c.xp += Math.max(0, Math.round(amount));
  while (c.level < MAX_LEVEL && c.xp >= xpToNext(c.level)) {
    c.xp -= xpToNext(c.level);
    c.level++;
    // Chaque build gagne ses propres points.
    c.unspentPoints += POINTS_PER_LEVEL;
    for (const b of BUILDS) if (b !== c.build) c.presets[b].unspentPoints += POINTS_PER_LEVEL;
    reached.push(c.level);
  }
  if (c.level >= MAX_LEVEL) c.xp = 0;
  return reached;
}

export type AssignResult = "ok" | "not_enough_points";

export function assignPoints(c: CharacterData, stat: StatName, points: number): AssignResult {
  if (!Number.isInteger(points) || points <= 0 || points > c.unspentPoints) return "not_enough_points";
  c.unspentPoints -= points;
  c.allocated[stat] += points;
  return "ok";
}

// ---------------------------------------------------------------------------
// Objets
// ---------------------------------------------------------------------------

export function newItemUid(): string {
  return randomUUID();
}

/**
 * Crée une instance d'objet. Équipement : statistiques de base, plus un bonus aléatoire
 * selon la rareté (`common` ou `uncommon`). Composants et âmes : rareté de la définition.
 */
export function createItem(
  defId: ItemDefId,
  options: { quantity?: number; rarity?: Rarity; rng?: () => number } = {},
): ItemInstance {
  const def = ITEMS_BY_ID.get(defId);
  if (!def) throw new Error(`objet inconnu : ${defId}`);
  const rng = options.rng ?? Math.random;
  if (def.kind === "consumable") {
    const base = { uid: newItemUid(), def: def.id, name: def.name, kind: def.kind, rarity: def.rarity, quantity: options.quantity ?? 1 };
    return { ...base, description: consumableDescription(def) };
  }
  if (def.kind !== "equipment") {
    return { uid: newItemUid(), def: def.id, name: def.name, kind: def.kind, rarity: def.rarity, quantity: options.quantity ?? 1 };
  }
  const rarity = options.rarity ?? "common";
  const stats: Partial<Record<StatName, number>> = { ...def.base };
  const bonus = EQUIPMENT_BONUS[rarity];
  if (bonus && def.bonusPool.length > 0) {
    for (let i = 0; i < bonus.rolls; i++) {
      const stat = def.bonusPool[Math.floor(rng() * def.bonusPool.length)]!;
      const roll = bonus.min + Math.floor(rng() * (bonus.max - bonus.min + 1));
      stats[stat] = (stats[stat] ?? 0) + Math.max(1, Math.round(roll * def.tier * BONUS_STAT_SCALE[stat]));
    }
  }
  return { uid: newItemUid(), def: def.id, name: def.name, kind: "equipment", rarity, quantity: 1, slot: def.slot, stats };
}

/**
 * Ajoute des objets à l'inventaire. Les composants et âmes s'empilent sur une pile
 * existante de la même définition. `received` : pour chaque objet ajouté, l'instance reçue
 * (pile : son uid, avec la quantité reçue). `lost` : objets qui n'ont pas tenu (inventaire plein).
 */
export function addItems(c: CharacterData, items: ItemInstance[]): { received: ItemInstance[]; lost: ItemInstance[] } {
  return addToContainer(c.inventory, config.player.inventorySlots, items);
}

/** Même règle qu'`addItems`, pour un contenant quelconque (inventaire ou coffre) de `slots` entrées. */
export function addToContainer(list: ItemInstance[], slots: number, items: ItemInstance[]): { received: ItemInstance[]; lost: ItemInstance[] } {
  const received: ItemInstance[] = [];
  const lost: ItemInstance[] = [];
  for (const item of items) {
    if (isStackable(item.kind)) {
      const stack = list.find((i) => i.def === item.def && i.rarity === item.rarity);
      if (stack) {
        stack.quantity += item.quantity;
        received.push({ ...stack, quantity: item.quantity });
        continue;
      }
    }
    if (list.length >= slots) {
      lost.push(structuredClone(item));
      continue;
    }
    list.push(structuredClone(item));
    received.push(structuredClone(item));
  }
  return { received, lost };
}

/** Vrai si `items` tiendraient tous dans l'inventaire (piles existantes ou emplacements libres). */
export function canHold(c: CharacterData, items: ItemInstance[]): boolean {
  return canHoldIn(c.inventory, config.player.inventorySlots, items);
}

/** Même règle que `canHold`, pour un contenant quelconque. */
export function canHoldIn(list: ItemInstance[], slots: number, items: ItemInstance[]): boolean {
  let free = slots - list.length;
  const newStacks = new Set<string>();
  for (const item of items) {
    if (isStackable(item.kind)) {
      const key = `${item.def}|${item.rarity}`;
      if (newStacks.has(key) || list.some((i) => i.def === item.def && i.rarity === item.rarity)) continue;
      newStacks.add(key);
    }
    free--;
  }
  return free >= 0;
}

// ---------------------------------------------------------------------------
// Coffre
// ---------------------------------------------------------------------------

export type TransferResult = "ok" | "invalid_item" | "storage_full" | "inventory_full";

/**
 * Déplace `quantity` unités d'un objet de `from` vers `to` (tout ou rien). Une pile partagée garde
 * son uid du côté source ; la partie déplacée rejoint une pile existante ou prend un nouvel uid.
 */
function transfer(from: ItemInstance[], to: ItemInstance[], toSlots: number, uid: string, quantity: number): "ok" | "invalid_item" | "full" {
  const idx = from.findIndex((i) => i.uid === uid);
  const item = from[idx];
  if (!item || !Number.isInteger(quantity) || quantity < 1 || quantity > item.quantity) return "invalid_item";
  const whole = quantity === item.quantity;
  const moved: ItemInstance = whole ? structuredClone(item) : { ...structuredClone(item), uid: newItemUid(), quantity };
  if (!canHoldIn(to, toSlots, [moved])) return "full";
  if (whole) from.splice(idx, 1);
  else item.quantity -= quantity;
  addToContainer(to, toSlots, [moved]);
  return "ok";
}

/** Dépose dans le coffre `quantity` unités d'un objet de l'inventaire (jamais un objet équipé). */
export function depositItem(c: CharacterData, uid: string, quantity: number): TransferResult {
  const r = transfer(c.inventory, c.storage, config.player.storageSlots, uid, quantity);
  return r === "full" ? "storage_full" : r;
}

/** Reprend du coffre `quantity` unités d'un objet. */
export function withdrawItem(c: CharacterData, uid: string, quantity: number): TransferResult {
  const r = transfer(c.storage, c.inventory, config.player.inventorySlots, uid, quantity);
  return r === "full" ? "inventory_full" : r;
}

/** Retire une unité d'une pile de l'inventaire (la pile disparaît à 0). */
export function consumeOne(c: CharacterData, uid: string): void {
  const idx = c.inventory.findIndex((i) => i.uid === uid);
  const item = c.inventory[idx];
  if (!item) return;
  item.quantity--;
  if (item.quantity <= 0) c.inventory.splice(idx, 1);
}

export type EquipResult = "ok" | "invalid_item" | "inventory_full";

/** Builds inactifs qui portent l'objet `uid`. */
export function wornByInactive(c: CharacterData, uid: string): Build[] {
  return BUILDS.filter((b) => b !== c.build && Object.values(c.presets[b].equipment).includes(uid));
}

/** Range un objet qui quitte le build actif : garde-robe s'il reste porté ailleurs, sinon inventaire. */
function stow(c: CharacterData, item: ItemInstance): void {
  if (wornByInactive(c, item.uid).length > 0) c.wardrobe.push(item);
  else c.inventory.push(item);
}

/**
 * Équipe dans le build actif un objet de l'inventaire ou de la garde-robe (porté par un autre build).
 * L'objet déjà porté à cet emplacement par le build actif est rangé (`stow`).
 */
export function equip(c: CharacterData, uid: string): EquipResult {
  let source = c.inventory;
  let idx = source.findIndex((i) => i.uid === uid);
  if (idx < 0) {
    source = c.wardrobe;
    idx = source.findIndex((i) => i.uid === uid);
  }
  const item = source[idx];
  if (!item || item.kind !== "equipment" || !item.slot) return "invalid_item";
  const previous = c.equipment[item.slot];
  // L'ancien objet va dans l'inventaire s'il n'est porté nulle part ailleurs : il faut la place
  // (libérée d'office si le nouvel objet sort de l'inventaire).
  if (previous && source !== c.inventory && wornByInactive(c, previous.uid).length === 0 && c.inventory.length >= config.player.inventorySlots) {
    return "inventory_full";
  }
  source.splice(idx, 1);
  if (previous) stow(c, previous);
  c.equipment[item.slot] = item;
  return "ok";
}

/** Retire l'objet d'un emplacement du build actif : `invalid_item` si l'emplacement est vide, `inventory_full`. */
export function unequip(c: CharacterData, slot: EquipSlot): EquipResult {
  const item = c.equipment[slot];
  if (!item) return "invalid_item";
  if (wornByInactive(c, item.uid).length === 0 && c.inventory.length >= config.player.inventorySlots) return "inventory_full";
  delete c.equipment[slot];
  stow(c, item);
  return "ok";
}

// ---------------------------------------------------------------------------
// Builds
// ---------------------------------------------------------------------------

/** Recopie les champs actifs dans le préréglage du build actif. */
export function syncActivePreset(c: CharacterData): void {
  const equipment: Partial<Record<EquipSlot, string>> = {};
  for (const slot of EQUIP_SLOTS) {
    const item = c.equipment[slot];
    if (item) equipment[slot] = item.uid;
  }
  c.presets[c.build] = {
    allocated: { ...c.allocated },
    unspentPoints: c.unspentPoints,
    skillOrder: [...c.autoCombat.config.skillOrder],
    equipment,
  };
}

/**
 * Change de build : sauvegarde le préréglage actif, charge celui du nouveau build et
 * répartit les objets portés entre l'équipement actif et la garde-robe.
 */
export function switchBuild(c: CharacterData, build: Build): void {
  if (build === c.build) return;
  syncActivePreset(c);
  const pool = new Map<string, ItemInstance>();
  for (const item of [...Object.values(c.equipment), ...c.wardrobe]) if (item) pool.set(item.uid, item);
  c.build = build;
  const preset = c.presets[build];
  c.allocated = { ...preset.allocated };
  c.unspentPoints = preset.unspentPoints;
  c.autoCombat.config = { ...c.autoCombat.config, skillOrder: [...preset.skillOrder] };
  c.equipment = {};
  for (const slot of EQUIP_SLOTS) {
    const uid = preset.equipment[slot];
    const item = uid ? pool.get(uid) : undefined;
    if (!item || item.slot !== slot) continue;
    c.equipment[slot] = item;
    pool.delete(item.uid);
  }
  c.wardrobe = [];
  // Le reste : garde-robe s'il est porté par un autre build, sinon inventaire (cas anormal, par prudence).
  for (const item of pool.values()) stow(c, item);
}

