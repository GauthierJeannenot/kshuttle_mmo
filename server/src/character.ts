/**
 * Données persistantes d'un personnage et règles pures qui s'y appliquent :
 * statistiques dérivées, XP et niveaux, points d'attributs, inventaire, équipement.
 *
 * Aucune dépendance au réseau ni à la simulation : tout est testable directement.
 */

import { randomUUID } from "node:crypto";
import type {
  Attribute,
  AutoCombatConfig,
  Build,
  EquipLocation,
  EquipSlot,
  HuntProgress,
  ItemDefId,
  ItemInstance,
  MonsterTypeId,
  Rarity,
  SkillId,
  StatKey,
  Vec2,
} from "../../shared/protocol.ts";
import { EQUIP_SLOTS, TWO_HANDED } from "../../shared/protocol.ts";
import { config } from "./config.ts";
import { consumableDescription, equipmentDef, isStackable, ITEMS_BY_ID } from "./content/items.ts";
import { buildCanWear, equipmentInstance, equipState, freshState, overRefine, type EquipState } from "./equipment.ts";
import { BUILDS, MAX_LEVEL, xpToNext } from "./content/progression.ts";
import {
  baseAttributes,
  computePlayerStats,
  raiseAttribute as raise,
  unspentPoints,
  type Attributes,
  type PlayerStats,
  type RaiseResult,
  type StatBonus,
  type StatModifier,
} from "./combat/stats.ts";

export { EQUIP_SLOTS };

/** Tout ce qui est sauvegardé d'un personnage (hors identité et jeton). */
export interface CharacterData {
  zone: string;
  pos: Vec2;
  hp: number;
  level: number;
  xp: number;
  /** Build actif. `attributes`, `equipment` et `autoCombat.config.skillOrder` sont les siens. */
  build: Build;
  /** Attributs de base du build actif (1 à 99) ; les points restants s'en déduisent (`unspent`). */
  attributes: Attributes;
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

/** Préréglage d'un build : ses attributs, son ordre de compétences et son équipement (par uid). */
export interface BuildPreset {
  attributes: Attributes;
  skillOrder: SkillId[];
  equipment: Partial<Record<EquipSlot, string>>;
}

/** Préréglage vierge d'un build : attributs à 1, tous ses points à répartir. */
export function freshPreset(equipment: Partial<Record<EquipSlot, string>> = {}): BuildPreset {
  return { attributes: baseAttributes(), skillOrder: [], equipment: { ...equipment } };
}

/** Seuil de repos par défaut de l'auto-combat (s'asseoir sous 50 % des PV). */
export const DEFAULT_REST_BELOW_PCT = 50;

export function defaultAutoConfig(): AutoCombatConfig {
  return { skillOrder: [], targets: "all", potionBelowPct: null, restBelowPct: DEFAULT_REST_BELOW_PCT };
}

/** Points d'attributs non dépensés du build actif. */
export function unspent(c: Pick<CharacterData, "level" | "attributes">): number {
  return unspentPoints(c.level, c.attributes);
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
    attributes: baseAttributes(),
    currency: 0,
    huntCurrency: 0,
    autoCombat: { enabled: false, config: defaultAutoConfig() },
    inventory: [],
    equipment: {},
    presets: Object.fromEntries(BUILDS.map((b) => [b, freshPreset()])) as Record<Build, BuildPreset>,
    wardrobe: [],
    hunts: {},
    storage: [],
    quests: { day: "", list: [], taken: false, auto: false },
  };
  data.hp = computeStats(data).derived.maxHp;
  return data;
}

/** Arme de départ de chaque build (la plus simple de son type). */
export const STARTER_WEAPON: Record<Build, ItemDefId> = {
  bulwark: "ash_blade",
  valkyrie: "ash_blade",
  thunder: "oak_cudgel",
  hunter: "ash_bow",
  runecaster: "seidr_wand",
  volva: "seidr_wand",
};

/**
 * Nouveau joueur : comme le novice de Ragnarok qui reçoit son couteau, il démarre avec l'arme de
 * départ de son build, portée.
 */
export function starterCharacterData(zone: string, pos: Vec2, build: Build): CharacterData {
  const data = newCharacterData(zone, pos, build);
  data.equipment.weapon = createItem(STARTER_WEAPON[build]);
  data.hp = computeStats(data).derived.maxHp;
  return data;
}

/** Ajoute un bonus à un autre (en place). */
export function addBonus(into: StatBonus, from: Partial<Record<StatKey, number>> | undefined): StatBonus {
  if (!from) return into;
  for (const [k, v] of Object.entries(from) as Array<[StatKey, number]>) into[k] = (into[k] ?? 0) + v;
  return into;
}

/** Objets portés par le build actif, chacun une fois (un couvre-chef couvrant occupe plusieurs emplacements). */
export function wornItems(c: Pick<CharacterData, "equipment">): ItemInstance[] {
  const seen = new Set<string>();
  const out: ItemInstance[] = [];
  for (const slot of EQUIP_SLOTS) {
    const item = c.equipment[slot];
    if (item && !seen.has(item.uid)) {
      seen.add(item.uid);
      out.push(item);
    }
  }
  return out;
}

/**
 * Stats du build actif : attributs, équipement (bonus totaux : raffinage, affixes, âmes) et `extra`
 * (renforts). Sur l'arme, `atk` est l'ATK d'arme ; ailleurs, une ATK fixe.
 */
export function computeStats(
  c: Pick<CharacterData, "build" | "level" | "attributes" | "equipment">,
  extra: StatBonus = {},
  modifiers: readonly StatModifier[] = [],
): PlayerStats {
  const bonus: StatBonus = {};
  let weaponAtk = 0;
  for (const item of wornItems(c)) {
    const total = item.equip?.total;
    if (!total) continue;
    if (item.equip?.weapon) {
      const { atk, ...rest } = total;
      weaponAtk += atk ?? 0;
      addBonus(bonus, rest);
    } else {
      addBonus(bonus, total);
    }
  }
  addBonus(bonus, extra);
  return computePlayerStats({
    build: c.build,
    level: c.level,
    attributes: c.attributes,
    bonus,
    weapon: c.equipment.weapon?.equip?.weapon?.type,
    weaponAtk,
    modifiers,
  });
}

/** Niveau d'arme portée (1 par défaut) et ATK aléatoire de sur-raffinage (0 à `max` par niveau au-delà du sûr). */
export function weaponRefineInfo(c: Pick<CharacterData, "equipment">): { level: number; overLevels: number; overMax: number } {
  const item = c.equipment.weapon;
  const def = item ? equipmentDef(item.def) : undefined;
  if (!item || !def?.weapon) return { level: 1, overLevels: 0, overMax: 0 };
  const over = overRefine(def, item.equip?.refine ?? 0);
  return { level: def.weapon.level, overLevels: over.levels, overMax: over.max };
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
    reached.push(c.level);
  }
  if (c.level >= MAX_LEVEL) c.xp = 0;
  return reached;
}

/** Monte un attribut du build actif (`attributeCost` par cran, tout ou rien). */
export function raiseAttribute(c: CharacterData, attribute: Attribute, amount: number): RaiseResult {
  return raise(c.attributes, c.level, attribute, amount);
}

// ---------------------------------------------------------------------------
// Objets
// ---------------------------------------------------------------------------

export function newItemUid(): string {
  return randomUUID();
}

/**
 * Crée une instance d'objet. Équipement : version neuve sans emplacement d'âme, sans affixe (`slotted` :
 * avec les emplacements du modèle ; `state` : état complet, pour le chargement). Autres : rareté de la définition.
 */
export function createItem(
  defId: ItemDefId,
  options: { quantity?: number; slotted?: boolean; state?: EquipState; uid?: string } = {},
): ItemInstance {
  const def = ITEMS_BY_ID.get(defId);
  if (!def) throw new Error(`objet inconnu : ${defId}`);
  const uid = options.uid ?? newItemUid();
  if (def.kind === "equipment") return equipmentInstance(def, options.state ?? freshState(def, options.slotted ?? false), uid);
  const base = { uid, def: def.id, name: def.name, kind: def.kind, rarity: def.rarity, quantity: options.quantity ?? 1, value: def.value };
  if (def.kind === "consumable") return { ...base, description: consumableDescription(def) };
  if (def.kind === "soul") return { ...base, description: def.description, soul: { location: def.location, description: def.description } };
  return base;
}

/** Quantité d'un composant dans l'inventaire (toutes piles). */
export function countItem(c: CharacterData, defId: ItemDefId): number {
  let n = 0;
  for (const i of c.inventory) if (i.def === defId) n += i.quantity;
  return n;
}

/** Retire `quantity` unités d'un composant de l'inventaire (tout ou rien ; vérifier avec `countItem`). */
export function removeItems(c: CharacterData, defId: ItemDefId, quantity: number): void {
  let left = quantity;
  for (let i = c.inventory.length - 1; i >= 0 && left > 0; i--) {
    const item = c.inventory[i]!;
    if (item.def !== defId) continue;
    const take = Math.min(left, item.quantity);
    item.quantity -= take;
    left -= take;
    if (item.quantity <= 0) c.inventory.splice(i, 1);
  }
}

/** Où se trouve un objet du joueur : inventaire, porté par le build actif, ou garde-robe. */
export function findOwnedItem(c: CharacterData, uid: string): { item: ItemInstance; where: "inventory" | "equipment" | "wardrobe" } | null {
  const inv = c.inventory.find((i) => i.uid === uid);
  if (inv) return { item: inv, where: "inventory" };
  for (const slot of EQUIP_SLOTS) {
    const item = c.equipment[slot];
    if (item?.uid === uid) return { item, where: "equipment" };
  }
  const w = c.wardrobe.find((i) => i.uid === uid);
  return w ? { item: w, where: "wardrobe" } : null;
}

/** Remplace partout (inventaire, emplacements, garde-robe) l'instance d'uid `item.uid` par `item`. */
export function replaceOwnedItem(c: CharacterData, item: ItemInstance): void {
  const i = c.inventory.findIndex((x) => x.uid === item.uid);
  if (i >= 0) c.inventory[i] = item;
  for (const slot of EQUIP_SLOTS) if (c.equipment[slot]?.uid === item.uid) c.equipment[slot] = item;
  const w = c.wardrobe.findIndex((x) => x.uid === item.uid);
  if (w >= 0) c.wardrobe[w] = item;
}

/** Retire un objet partout : inventaire, emplacements du build actif, garde-robe et préréglages (objet détruit). */
export function destroyOwnedItem(c: CharacterData, uid: string): void {
  c.inventory = c.inventory.filter((i) => i.uid !== uid);
  for (const slot of EQUIP_SLOTS) if (c.equipment[slot]?.uid === uid) delete c.equipment[slot];
  c.wardrobe = c.wardrobe.filter((i) => i.uid !== uid);
  for (const b of BUILDS) {
    const eq = c.presets[b].equipment;
    for (const slot of EQUIP_SLOTS) if (eq[slot] === uid) delete eq[slot];
  }
}

export { equipState };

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

export type EquipResult = "ok" | "invalid_item" | "inventory_full" | "wrong_build" | "not_unlocked";

/** Builds inactifs qui portent l'objet `uid`. */
export function wornByInactive(c: CharacterData, uid: string): Build[] {
  return BUILDS.filter((b) => b !== c.build && Object.values(c.presets[b].equipment).includes(uid));
}

/** Range un objet qui quitte le build actif : garde-robe s'il reste porté ailleurs, sinon inventaire. */
function stow(c: CharacterData, item: ItemInstance): void {
  if (wornByInactive(c, item.uid).length > 0) c.wardrobe.push(item);
  else c.inventory.push(item);
}

/** L'arme portée est-elle à deux mains ? */
function twoHandedWeapon(c: Pick<CharacterData, "equipment">): boolean {
  const t = c.equipment.weapon?.equip?.weapon?.type;
  return !!t && TWO_HANDED.includes(t);
}

/**
 * Emplacements que prendrait l'objet : ses emplacements (un accessoire : le premier emplacement d'accessoire
 * libre, sinon `accessory_1`). `null` si l'objet ne se porte pas.
 */
export function targetSlots(c: Pick<CharacterData, "equipment">, item: ItemInstance): EquipSlot[] | null {
  const locs = item.equip?.locations;
  if (!locs || locs.length === 0) return null;
  return locs.map((l: EquipLocation): EquipSlot => {
    if (l !== "accessory") return l;
    if (!c.equipment.accessory_1) return "accessory_1";
    if (!c.equipment.accessory_2) return "accessory_2";
    return "accessory_1";
  });
}

/** Le build actif peut-il porter cet objet maintenant (build, type d'arme, niveau) ? */
export function canWear(c: Pick<CharacterData, "build" | "level">, item: ItemInstance): EquipResult {
  const def = equipmentDef(item.def);
  if (!def) return "invalid_item";
  if (!buildCanWear(def, c.build)) return "wrong_build";
  if (def.minLevel > c.level) return "not_unlocked";
  return "ok";
}

/**
 * Équipe dans le build actif un objet de l'inventaire ou de la garde-robe (porté par un autre build).
 * Les objets déjà portés aux emplacements visés (et le bouclier, pour une arme à deux mains) sont rangés (`stow`).
 */
export function equip(c: CharacterData, uid: string): EquipResult {
  let source = c.inventory;
  let idx = source.findIndex((i) => i.uid === uid);
  if (idx < 0) {
    source = c.wardrobe;
    idx = source.findIndex((i) => i.uid === uid);
  }
  const item = source[idx];
  if (!item || item.kind !== "equipment") return "invalid_item";
  const slots = targetSlots(c, item);
  if (!slots) return "invalid_item";
  const allowed = canWear(c, item);
  if (allowed !== "ok") return allowed;
  const type = item.equip?.weapon?.type;
  const twoHanded = !!type && TWO_HANDED.includes(type);
  if (slots.includes("shield") && twoHandedWeapon(c)) return "invalid_item";
  const displacedSlots: EquipSlot[] = twoHanded ? [...slots, "shield"] : slots;
  const displaced: ItemInstance[] = [];
  for (const slot of displacedSlots) {
    const prev = c.equipment[slot];
    if (prev && !displaced.some((d) => d.uid === prev.uid)) displaced.push(prev);
  }
  // Les anciens objets vont dans l'inventaire s'ils ne sont portés nulle part ailleurs : il faut la place
  // (une place est libérée d'office si le nouvel objet sort de l'inventaire).
  const toInventory = displaced.filter((d) => wornByInactive(c, d.uid).length === 0).length;
  const free = config.player.inventorySlots - c.inventory.length + (source === c.inventory ? 1 : 0);
  if (toInventory > free) return "inventory_full";
  source.splice(idx, 1);
  for (const prev of displaced) {
    for (const slot of EQUIP_SLOTS) if (c.equipment[slot]?.uid === prev.uid) delete c.equipment[slot];
    stow(c, prev);
  }
  for (const slot of slots) c.equipment[slot] = item;
  return "ok";
}

/** Retire l'objet d'un emplacement du build actif (de tous ses emplacements) : `invalid_item` si vide, `inventory_full`. */
export function unequip(c: CharacterData, slot: EquipSlot): EquipResult {
  const item = c.equipment[slot];
  if (!item) return "invalid_item";
  if (wornByInactive(c, item.uid).length === 0 && c.inventory.length >= config.player.inventorySlots) return "inventory_full";
  for (const s of EQUIP_SLOTS) if (c.equipment[s]?.uid === item.uid) delete c.equipment[s];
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
    attributes: { ...c.attributes },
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
  c.attributes = { ...preset.attributes };
  c.autoCombat.config = { ...c.autoCombat.config, skillOrder: [...preset.skillOrder] };
  c.equipment = {};
  const placed = new Set<string>();
  for (const slot of EQUIP_SLOTS) {
    const uid = preset.equipment[slot];
    const item = uid ? pool.get(uid) : undefined;
    if (!item || !slotFits(item, slot) || canWear(c, item) !== "ok") continue;
    c.equipment[slot] = item;
    placed.add(item.uid);
  }
  for (const uid of placed) pool.delete(uid);
  c.wardrobe = [];
  // Le reste : garde-robe s'il est porté par un autre build, sinon inventaire (cas anormal, par prudence).
  for (const item of pool.values()) stow(c, item);
}


/** L'objet peut-il occuper cet emplacement ? */
export function slotFits(item: ItemInstance, slot: EquipSlot): boolean {
  const locs = item.equip?.locations ?? [];
  if (slot === "accessory_1" || slot === "accessory_2") return locs.includes("accessory");
  return locs.includes(slot);
}

/**
 * Retire du build actif ce qu'il ne peut plus porter (build, type d'arme, niveau, emplacement) : vers
 * l'inventaire, sinon le coffre (qui peut alors dépasser sa taille). Renvoie le nombre d'objets retirés.
 */
export function dropUnwearable(c: CharacterData): number {
  let n = 0;
  for (const item of wornItems(c)) {
    const slots = EQUIP_SLOTS.filter((s) => c.equipment[s]?.uid === item.uid);
    if (canWear(c, item) === "ok" && slots.every((s) => slotFits(item, s))) continue;
    for (const s of slots) delete c.equipment[s];
    n++;
    if (wornByInactive(c, item.uid).length > 0) c.wardrobe.push(item);
    else if (c.inventory.length < config.player.inventorySlots) c.inventory.push(item);
    else c.storage.push(item);
  }
  if (c.equipment.shield && twoHandedWeapon(c)) {
    const shield = c.equipment.shield;
    delete c.equipment.shield;
    n++;
    if (wornByInactive(c, shield.uid).length > 0) c.wardrobe.push(shield);
    else if (c.inventory.length < config.player.inventorySlots) c.inventory.push(shield);
    else c.storage.push(shield);
  }
  return n;
}
