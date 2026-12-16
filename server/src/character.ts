/**
 * Données persistantes d'un personnage et règles pures qui s'y appliquent :
 * statistiques dérivées, XP et niveaux, points d'attributs, inventaire, équipement.
 *
 * Aucune dépendance au réseau ni à la simulation : tout est testable directement.
 */

import { randomUUID } from "node:crypto";
import type {
  AutoCombatConfig,
  EquipSlot,
  HuntProgress,
  ItemDefId,
  ItemInstance,
  MonsterTypeId,
  Rarity,
  Role,
  StatName,
  Vec2,
} from "../../shared/protocol.ts";
import { config } from "./config.ts";
import { BONUS_STAT_SCALE, consumableDescription, EQUIPMENT_BONUS, isStackable, ITEMS_BY_ID } from "./content/items.ts";
import { MAX_LEVEL, POINTS_PER_LEVEL, roleStats, STAT_NAMES, STAT_PER_POINT, xpToNext } from "./content/progression.ts";

export const EQUIP_SLOTS: readonly EquipSlot[] = ["weapon", "head", "body", "hands", "feet", "accessory"];

/** Tout ce qui est sauvegardé d'un personnage (hors identité et jeton). */
export interface CharacterData {
  zone: string;
  pos: Vec2;
  hp: number;
  level: number;
  xp: number;
  role: Role;
  /** Points d'attributs répartis, par statistique. */
  allocated: Record<StatName, number>;
  unspentPoints: number;
  currency: number;
  huntCurrency: number;
  autoCombat: { enabled: boolean; config: AutoCombatConfig };
  /** Objets non équipés. */
  inventory: ItemInstance[];
  equipment: Partial<Record<EquipSlot, ItemInstance>>;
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
}

export function emptyStats(): Record<StatName, number> {
  return { maxHp: 0, attack: 0, defense: 0, power: 0, heal: 0 };
}

export function defaultAutoConfig(): AutoCombatConfig {
  return { skillOrder: [], targets: "all", potionBelowPct: null };
}

/** Données d'un nouveau personnage. */
export function newCharacterData(zone: string, pos: Vec2, role: Role): CharacterData {
  const data: CharacterData = {
    zone,
    pos: { ...pos },
    hp: 0,
    level: 1,
    xp: 0,
    role,
    allocated: emptyStats(),
    unspentPoints: 0,
    currency: 0,
    huntCurrency: 0,
    autoCombat: { enabled: false, config: defaultAutoConfig() },
    inventory: [],
    equipment: {},
    hunts: {},
    storage: [],
    quests: { day: "", list: [] },
  };
  data.hp = computeStats(data).maxHp;
  return data;
}

/** Statistiques dérivées : rôle et niveau, plus points répartis, plus équipement. */
export function computeStats(c: Pick<CharacterData, "role" | "level" | "allocated" | "equipment">): Record<StatName, number> {
  const out = roleStats(c.role, c.level);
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
    c.unspentPoints += POINTS_PER_LEVEL;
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

/** Équipe un objet de l'inventaire ; l'objet déjà porté à cet emplacement y retourne. */
export function equip(c: CharacterData, uid: string): EquipResult {
  const idx = c.inventory.findIndex((i) => i.uid === uid);
  const item = c.inventory[idx];
  if (!item || item.kind !== "equipment" || !item.slot) return "invalid_item";
  c.inventory.splice(idx, 1);
  const previous = c.equipment[item.slot];
  if (previous) c.inventory.push(previous);
  c.equipment[item.slot] = item;
  return "ok";
}

/** Range l'objet d'un emplacement dans l'inventaire : `invalid_item` si l'emplacement est vide, `inventory_full`. */
export function unequip(c: CharacterData, slot: EquipSlot): EquipResult {
  const item = c.equipment[slot];
  if (!item) return "invalid_item";
  if (c.inventory.length >= config.player.inventorySlots) return "inventory_full";
  delete c.equipment[slot];
  c.inventory.push(item);
  return "ok";
}
