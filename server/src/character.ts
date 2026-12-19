/**
 * Données persistantes d'un personnage et règles pures qui s'y appliquent :
 * statistiques dérivées, XP et niveaux, points d'attributs, inventaire, équipement.
 *
 * Aucune dépendance au réseau ni à la simulation : tout est testable directement.
 */

import type { HomunData } from "./homunculus.ts";
import type { StoredDaily } from "./daily.ts";
import { randomUUID } from "node:crypto";
import type {
  Attribute,
  AutoCombatConfig,
  BaseClass,
  Evolution,
  Job,
  SkillTree,
  TreeState,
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
  VendingSale,
} from "../../shared/protocol.ts";
import { AUTO_SKILL_SLOTS, BONUS_HOUR, BUILD_SLOTS, FORGE_RANKING, BASIC_ATTACK, CURABLE_AILMENTS, baseClassOf, DUAL_WIELD, EQUIP_SLOTS, EVOLUTION_BASE, EVOLUTION_MIN_LEVEL, isEvolution, jobXpToNext, MAX_JOB_LEVEL, SUPPORT_SKILL_SLOTS, TWO_HANDED } from "../../shared/protocol.ts";
import { config } from "./config.ts";
import { consumableDescription, equipmentDef, isStackable, ITEMS_BY_ID } from "./content/items.ts";
import { jobCanWear, equipmentInstance, equipState, freshState, overRefine, type EquipState } from "./equipment.ts";
import { MAX_LEVEL, xpToNext } from "./content/progression.ts";
import { requirementsMet, SKILLS_BY_ID, spentPoints, treeOf, treePoints, type PassiveEffect, type SkillDef } from "./content/skills.ts";
import {
  baseAttributes,
  computePlayerStats,
  weaponFits,
  jobBonus,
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
  /** Classe du personnage (2.20 : une seule, la classe de départ puis l'évolution prise, définitive). */
  job: Job;
  /** Niveau et XP de métier : la classe de départ, et l'évolution une fois prise. */
  jobs: Partial<Record<Job, JobProgress>>;
  /** Build actif (0 à `BUILD_SLOTS - 1`). `attributes`, `skills`, `equipment`, barres d'auto-combat sont les siens. */
  build: number;
  /** Attributs de base du build actif (1 à 99) ; les points restants s'en déduisent (`unspent`). */
  attributes: Attributes;
  /** Compétences apprises du build actif, par arbre. */
  skills: SkillAllocation;
  currency: number;
  huntCurrency: number;
  autoCombat: { enabled: boolean; config: AutoCombatConfig };
  /** Objets portés par aucun build. */
  inventory: ItemInstance[];
  /** Équipement du build actif. */
  equipment: Partial<Record<EquipSlot, ItemInstance>>;
  /**
   * Préréglages des `BUILD_SLOTS` builds (2.20). Celui du build actif n'est à jour qu'après `syncActivePreset` :
   * les champs actifs ci-dessus font foi pour lui.
   */
  presets: JobPreset[];
  /** Objets portés par au moins un build inactif et pas par le build actif. */
  wardrobe: ItemInstance[];
  /** Paliers de chasse : progression par type de monstre. */
  hunts: Record<MonsterTypeId, HuntProgress>;
  /** Coffre (ouvert auprès du gardien, en ville). */
  storage: ItemInstance[];
  /** Chariot (2.16) : gardé même sans chariot actif (on peut alors seulement en sortir). */
  cart: ItemInstance[];
  /** Points au classement des forgerons (2.16, `FORGE_RANKING`). */
  forgePoints: number;
  /** Homoncule de l'Alchimiste (2.21), absent tant qu'aucun n'a été créé. */
  homun?: HomunData;
  /** Quêtes journalières du jour `day` (voir `quests.ts`). */
  quests: StoredQuests;
  /** Heure de bonus et premier coup de boss du jour (contrat 2.25, voir `daily.ts`). */
  daily: StoredDaily;
  /** Échoppe ouverte (contrat 2.17), absente = fermée. Sauvegardée pour les échoppes hors ligne. */
  vending?: StoredVending;
}

/** Échoppe telle que sauvegardée : les objets restent dans l'inventaire, désignés par leur uid. */
export interface StoredVending {
  title: string;
  entries: Array<{ uid: string; quantity: number; price: number }>;
  sales: VendingSale[];
  earned: number;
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

/** Niveau et XP de métier d'une classe. */
export interface JobProgress {
  level: number;
  xp: number;
}

/** Niveaux appris par arbre : `base` = arbre de la classe de départ, `evolution` = celui de l'évolution. */
export interface SkillAllocation {
  base: Record<SkillId, number>;
  evolution: Record<SkillId, number>;
}

/** Préréglage d'un build : attributs, compétences apprises, ordre d'auto-combat, équipement (par uid). */
export interface JobPreset {
  attributes: Attributes;
  skills: SkillAllocation;
  skillOrder: SkillId[];
  /** Liste de soutien (renforts). */
  supportOrder: SkillId[];
  equipment: Partial<Record<EquipSlot, string>>;
}

/** Préréglages vierges des `BUILD_SLOTS` builds. */
export function freshPresets(): JobPreset[] {
  return Array.from({ length: BUILD_SLOTS }, () => freshPreset());
}

export function emptySkills(): SkillAllocation {
  return { base: {}, evolution: {} };
}

/** Préréglage vierge d'un build : attributs à 1, tous ses points à répartir. */
export function freshPreset(equipment: Partial<Record<EquipSlot, string>> = {}): JobPreset {
  return { attributes: baseAttributes(), skills: emptySkills(), skillOrder: [], supportOrder: [], equipment: { ...equipment } };
}

/**
 * Barre et liste de soutien remises en ordre : compétences connues, actives, sans doublon ; les renforts vont
 * dans la liste de soutien (ceux de la barre y passent, à la suite), le reste sur la barre ; `AUTO_SKILL_SLOTS`
 * et `SUPPORT_SKILL_SLOTS` au plus. `keep` filtre en plus (compétences apprises).
 */
export function normalizeBars(
  skillOrder: readonly SkillId[],
  supportOrder: readonly SkillId[],
  keep: (id: SkillId) => boolean = () => true,
): { skillOrder: SkillId[]; supportOrder: SkillId[] } {
  const bar: SkillId[] = [];
  const support: SkillId[] = [];
  for (const id of [...supportOrder, ...skillOrder]) {
    const skill = SKILLS_BY_ID.get(id);
    if (!skill || skill.basic || skill.chained || skill.target === "passive" || !keep(id)) continue;
    if (bar.includes(id) || support.includes(id)) continue;
    if (skill.support) {
      if (support.length < SUPPORT_SKILL_SLOTS) support.push(id);
    } else if (bar.length < AUTO_SKILL_SLOTS) {
      bar.push(id);
    }
  }
  // La barre garde son ordre propre (les renforts venus de la barre se rangent après la liste de soutien).
  return { skillOrder: bar, supportOrder: support };
}

/** Seuil de repos par défaut de l'auto-combat (s'asseoir sous 50 % des PV). */
export const DEFAULT_REST_BELOW_PCT = 50;

export function defaultAutoConfig(): AutoCombatConfig {
  return { skillOrder: [], supportOrder: [], targets: "all", potionBelowPct: null, restBelowPct: DEFAULT_REST_BELOW_PCT, hunt: { mode: "zone" }, cureAilments: [...CURABLE_AILMENTS], bosses: "avoid" };
}

/** Points d'attributs non dépensés de la classe active. */
export function unspent(c: Pick<CharacterData, "level" | "attributes">): number {
  return unspentPoints(c.level, c.attributes);
}

/** Données d'un nouveau personnage. */
export function newCharacterData(zone: string, pos: Vec2, job: BaseClass): CharacterData {
  const data: CharacterData = {
    zone,
    pos: { ...pos },
    hp: 0,
    level: 1,
    xp: 0,
    job,
    jobs: { [job]: { level: 1, xp: 0 } },
    build: 0,
    attributes: baseAttributes(),
    skills: emptySkills(),
    currency: 0,
    huntCurrency: 0,
    autoCombat: { enabled: false, config: defaultAutoConfig() },
    inventory: [],
    equipment: {},
    presets: freshPresets(),
    wardrobe: [],
    hunts: {},
    storage: [],
    cart: [],
    forgePoints: 0,
    quests: { day: "", list: [], taken: false, auto: false },
    daily: { day: "", bonusMs: BONUS_HOUR.durationMs, bonusActive: false, firstHits: [] },
  };
  data.hp = computeStats(data).derived.maxHp;
  return data;
}

/**
 * Arme de départ de chaque classe : l'arme de début de Ragnarok de son type (Sword, Bow, Rod, Mace, Knife,
 * Axe), niveau requis ramené à 1.
 */
export const STARTER_WEAPON: Record<BaseClass, ItemDefId> = {
  guardian: "ash_blade",
  archer: "yew_bow",
  mage: "seidr_wand",
  support: "oak_cudgel",
  thief: "birch_knife",
  merchant: "hand_axe",
};

/** Potions basiques offertes à la création (Gorgée d'hydromel, 100 PV, niveau 1). */
export const STARTER_POTION: ItemDefId = "mead_sip";
export const STARTER_POTION_COUNT = 10;

/**
 * Nouveau joueur : comme le novice de Ragnarok qui reçoit son couteau, il démarre avec l'arme de
 * départ de sa classe, portée, et quelques potions basiques dans l'inventaire.
 */
export function starterCharacterData(zone: string, pos: Vec2, job: BaseClass): CharacterData {
  const data = newCharacterData(zone, pos, job);
  data.equipment.weapon = createItem(STARTER_WEAPON[job]);
  // Les trois builds démarrent avec l'arme de départ en main.
  for (const preset of data.presets) preset.equipment.weapon = data.equipment.weapon.uid;
  data.inventory.push(createItem(STARTER_POTION, { quantity: STARTER_POTION_COUNT }));
  data.hp = computeStats(data).derived.maxHp;
  return data;
}

/** Ajoute un bonus à un autre (en place). */
export function addBonus(into: StatBonus, from: Partial<Record<StatKey, number>> | undefined): StatBonus {
  if (!from) return into;
  for (const [k, v] of Object.entries(from) as Array<[StatKey, number]>) into[k] = (into[k] ?? 0) + v;
  return into;
}

/** Objets portés par la classe active, chacun une fois (un couvre-chef couvrant occupe plusieurs emplacements). */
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
 * Stats de la classe active : attributs, bonus de niveau de métier, équipement (bonus totaux : raffinage, affixes,
 * âmes), compétences passives et `extra` (renforts). Sur l'arme, `atk` est l'ATK d'arme ; ailleurs, une ATK fixe.
 */
export function computeStats(
  c: Pick<CharacterData, "job" | "jobs" | "level" | "attributes" | "equipment" | "skills">,
  extra: StatBonus = {},
  modifiers: readonly StatModifier[] = [],
  rankedSmiths: ReadonlySet<string> = new Set(),
): PlayerStats {
  const bonus: StatBonus = {};
  let weaponAtk = 0;
  let offhandAtk = 0;
  const offhand = offhandWeapon(c);
  for (const item of wornItems(c)) {
    const total = item.equip?.total;
    if (!total) continue;
    if (item.equip?.weapon) {
      const { atk, ...rest } = total;
      // Classement des forgerons (2.16) : arme d'un forgeron classé.
      const crafter = item.equip.weapon.crafter;
      const itemAtk = (atk ?? 0) + (crafter && rankedSmiths.has(crafter) ? FORGE_RANKING.atkBonus : 0);
      // Arme de la main gauche (2.23) : ATK à part, elle frappe à son propre coup.
      if (item === offhand) offhandAtk += itemAtk;
      else weaponAtk += itemAtk;
      addBonus(bonus, rest);
    } else {
      addBonus(bonus, total);
    }
  }
  addBonus(bonus, jobBonus(c.job, jobLevel(c, c.job)));
  const weaponType = c.equipment.weapon?.equip?.weapon?.type;
  for (const p of passivesOf(c)) {
    if (p.kind === "stat" && weaponFits(p.weapons, weaponType)) addBonus(bonus, { [p.stat]: p.amount });
  }
  addBonus(bonus, extra);
  return computePlayerStats({
    job: c.job,
    level: c.level,
    attributes: c.attributes,
    bonus,
    weapon: c.equipment.weapon?.equip?.weapon?.type,
    weaponAtk,
    ...(offhand ? { offhand: offhand.equip!.weapon!.type, offhandAtk } : {}),
    modifiers,
  });
}

/** Arme portée en main gauche (2.23, `DUAL_WIELD`), dans l'emplacement du bouclier. */
export function offhandWeapon(c: Pick<CharacterData, "equipment">): ItemInstance | undefined {
  const item = c.equipment.shield;
  return item?.equip?.weapon ? item : undefined;
}

/** Niveau d'arme portée (1 par défaut) et ATK aléatoire de sur-raffinage (0 à `max` par niveau au-delà du sûr). */
export function weaponRefineInfo(c: Pick<CharacterData, "equipment">, hand: "right" | "left" = "right"): { level: number; overLevels: number; overMax: number } {
  const item = hand === "left" ? offhandWeapon(c) : c.equipment.weapon;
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

/** Monte un attribut de la classe active (`attributeCost` par cran, tout ou rien). */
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
  if (def.kind === "consumable") return { ...base, description: consumableDescription(def), ...(def.buff || def.oil ? { throwable: true as const } : {}) };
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

/** Où se trouve un objet du joueur : inventaire, porté par la classe active, ou garde-robe. */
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

/** Retire un objet partout : inventaire, emplacements de la classe active, garde-robe et préréglages (objet détruit). */
export function destroyOwnedItem(c: CharacterData, uid: string): void {
  c.inventory = c.inventory.filter((i) => i.uid !== uid);
  for (const slot of EQUIP_SLOTS) if (c.equipment[slot]?.uid === uid) delete c.equipment[slot];
  c.wardrobe = c.wardrobe.filter((i) => i.uid !== uid);
  for (const preset of Object.values(c.presets)) {
    if (!preset) continue;
    const eq = preset.equipment;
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
  return addToContainer(c.inventory, inventorySlotsOf(c), items);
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
  return canHoldIn(c.inventory, inventorySlotsOf(c), items);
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

/** Range dans le chariot `quantity` unités d'un objet de l'inventaire (2.16). */
export function cartPutItem(c: CharacterData, uid: string, quantity: number): TransferResult | "cart_full" {
  const r = transfer(c.inventory, c.cart, cartSlotsOf(c), uid, quantity);
  return r === "full" ? "cart_full" : r;
}

/** Sort du chariot `quantity` unités d'un objet (2.16). */
export function cartTakeItem(c: CharacterData, uid: string, quantity: number): TransferResult {
  const r = transfer(c.cart, c.inventory, inventorySlotsOf(c), uid, quantity);
  return r === "full" ? "inventory_full" : r;
}

/** Reprend du coffre `quantity` unités d'un objet. */
export function withdrawItem(c: CharacterData, uid: string, quantity: number): TransferResult {
  const r = transfer(c.storage, c.inventory, inventorySlotsOf(c), uid, quantity);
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

export type EquipResult = "ok" | "invalid_item" | "inventory_full" | "wrong_job" | "not_unlocked";

/** Builds inactifs qui portent l'objet `uid`. */
export function wornByInactive(c: Pick<CharacterData, "build" | "presets">, uid: string): number[] {
  const out: number[] = [];
  c.presets.forEach((p, i) => {
    if (i !== c.build && Object.values(p.equipment).includes(uid)) out.push(i);
  });
  return out;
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

/** La classe active peut-elle porter cet objet maintenant (classe, type d'arme, niveau) ? */
export function canWear(c: Pick<CharacterData, "job" | "level">, item: ItemInstance): EquipResult {
  const def = equipmentDef(item.def);
  if (!def) return "invalid_item";
  if (!jobCanWear(def, c.job)) return "wrong_job";
  if (def.minLevel > c.level) return "not_unlocked";
  return "ok";
}

/**
 * Équipe dans la classe active un objet de l'inventaire ou de la garde-robe (porté par une autre classe).
 * Les objets déjà portés aux emplacements visés (et le bouclier, pour une arme à deux mains) sont rangés (`stow`).
 */
export function equip(c: CharacterData, uid: string, offhand = false): EquipResult {
  let source = c.inventory;
  let idx = source.findIndex((i) => i.uid === uid);
  if (idx < 0) {
    source = c.wardrobe;
    idx = source.findIndex((i) => i.uid === uid);
  }
  const item = source[idx];
  if (!item || item.kind !== "equipment") return "invalid_item";
  const slots = offhand ? (["shield"] as EquipSlot[]) : targetSlots(c, item);
  if (!slots) return "invalid_item";
  const allowed = canWear(c, item);
  if (allowed !== "ok") return allowed;
  // Main gauche (2.23) : une arme de `DUAL_WIELD`, avec une arme à une main en main droite.
  if (offhand && (!slotFits(item, "shield", c.job) || !c.equipment.weapon)) return "invalid_item";
  const type = item.equip?.weapon?.type;
  const twoHanded = !offhand && !!type && TWO_HANDED.includes(type);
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
  const free = inventorySlotsOf(c) - c.inventory.length + (source === c.inventory ? 1 : 0);
  if (toInventory > free) return "inventory_full";
  source.splice(idx, 1);
  for (const prev of displaced) {
    for (const slot of EQUIP_SLOTS) if (c.equipment[slot]?.uid === prev.uid) delete c.equipment[slot];
    stow(c, prev);
  }
  for (const slot of slots) c.equipment[slot] = item;
  return "ok";
}

/** Retire l'objet d'un emplacement de la classe active (de tous ses emplacements) : `invalid_item` si vide, `inventory_full`. */
export function unequip(c: CharacterData, slot: EquipSlot): EquipResult {
  const item = c.equipment[slot];
  if (!item) return "invalid_item";
  // Sans arme en main droite, l'arme de la main gauche part aussi (2.23).
  const left = slot === "weapon" ? offhandWeapon(c) : undefined;
  const leaving = left ? [item, left] : [item];
  const toInventory = leaving.filter((i) => wornByInactive(c, i.uid).length === 0).length;
  if (toInventory > inventorySlotsOf(c) - c.inventory.length) return "inventory_full";
  for (const it of leaving) {
    for (const s of EQUIP_SLOTS) if (c.equipment[s]?.uid === it.uid) delete c.equipment[s];
    stow(c, it);
  }
  return "ok";
}

// ---------------------------------------------------------------------------
// Classes, niveaux de métier et compétences (contrat 2.11)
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
    skills: { base: { ...c.skills.base }, evolution: { ...c.skills.evolution } },
    skillOrder: [...c.autoCombat.config.skillOrder],
    supportOrder: [...c.autoCombat.config.supportOrder],
    equipment,
  };
}

/** Niveau de métier d'une classe (0 si jamais jouée). */
export function jobLevel(c: Pick<CharacterData, "jobs">, job: Job): number {
  return c.jobs[job]?.level ?? 0;
}

/** Vrai pour un numéro de build valable (entier de 0 à `BUILD_SLOTS - 1`). */
export function isBuildSlot(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= 0 && (n as number) < BUILD_SLOTS;
}

/** Objets portés par un build (actif ou non), par uid. */
function wornPool(c: CharacterData): Map<string, ItemInstance> {
  const pool = new Map<string, ItemInstance>();
  for (const item of [...Object.values(c.equipment), ...c.wardrobe]) if (item) pool.set(item.uid, item);
  return pool;
}

/**
 * Charge le build `slot` depuis son préréglage : ce qu'il porte (pris dans `pool`) va dans l'équipement actif,
 * le reste du pool à la garde-robe s'il est porté par un autre build, sinon à l'inventaire, sinon au coffre.
 */
function loadBuild(c: CharacterData, slot: number, pool: Map<string, ItemInstance>): void {
  c.build = slot;
  const preset = c.presets[slot]!;
  c.attributes = { ...preset.attributes };
  c.skills = { base: { ...preset.skills.base }, evolution: { ...preset.skills.evolution } };
  c.autoCombat.config = { ...c.autoCombat.config, skillOrder: [...preset.skillOrder], supportOrder: [...preset.supportOrder] };
  c.equipment = {};
  for (const s of EQUIP_SLOTS) {
    const uid = preset.equipment[s];
    const item = uid ? pool.get(uid) : undefined;
    if (!item || !slotFits(item, s, c.job) || canWear(c, item) !== "ok") continue;
    c.equipment[s] = item;
  }
  for (const item of Object.values(c.equipment)) if (item) pool.delete(item.uid);
  c.wardrobe = [];
  for (const item of pool.values()) {
    if (wornByInactive(c, item.uid).length > 0) c.wardrobe.push(item);
    else if (c.inventory.length < inventorySlotsOf(c)) c.inventory.push(item);
    else c.storage.push(item);
  }
  // L'équipement actif a pu être refusé (emplacement, arme à deux mains) : le préréglage suit.
  syncActivePreset(c);
}

/**
 * Passe à un autre build enregistré (2.20) : sauvegarde le préréglage actif, charge celui de `slot` et
 * répartit les objets portés entre l'équipement actif et la garde-robe.
 */
export function switchBuild(c: CharacterData, slot: number): void {
  if (slot === c.build || !isBuildSlot(slot)) return;
  syncActivePreset(c);
  loadBuild(c, slot, wornPool(c));
}

/** Remet à zéro les attributs du build actif (2.20) : tous à 1, points rendus. */
export function resetAttributes(c: CharacterData): void {
  c.attributes = baseAttributes();
}

export type EvolveResult = "ok" | "not_unlocked";

/** Le personnage peut-il prendre cette évolution (sa classe de départ, au métier max, niveau suffisant) ? */
export function canEvolve(c: Pick<CharacterData, "job" | "jobs" | "level">, job: Evolution): boolean {
  return !isEvolution(c.job) && EVOLUTION_BASE[job] === c.job && jobLevel(c, c.job) >= MAX_JOB_LEVEL && c.level >= EVOLUTION_MIN_LEVEL;
}

/**
 * Évoluer, une fois pour toutes (2.20) : la classe devient l'évolution, au métier 1. Chaque build garde ses
 * attributs et son arbre de départ ; l'arbre de l'évolution part vide ; l'équipement que l'évolution ne peut
 * pas porter quitte les builds (inventaire, sinon coffre).
 */
export function evolve(c: CharacterData, job: Evolution): EvolveResult {
  if (!canEvolve(c, job)) return "not_unlocked";
  syncActivePreset(c);
  const pool = wornPool(c);
  c.job = job;
  c.jobs[job] = { level: 1, xp: 0 };
  for (const preset of c.presets) {
    preset.skills.evolution = {};
    for (const s of EQUIP_SLOTS) {
      const uid = preset.equipment[s];
      const item = uid ? pool.get(uid) : undefined;
      if (!item || !slotFits(item, s, c.job) || canWear(c, item) !== "ok") delete preset.equipment[s];
    }
  }
  loadBuild(c, c.build, pool);
  return "ok";
}

/** Points totaux d'un arbre du build actif : l'arbre de départ d'une évolution a les 40 points du métier max. */
function treeTotal(c: Pick<CharacterData, "job" | "jobs">, tree: SkillTree): number {
  if (tree === "evolution") return isEvolution(c.job) ? treePoints(jobLevel(c, c.job)) : 0;
  return treePoints(isEvolution(c.job) ? MAX_JOB_LEVEL : jobLevel(c, c.job));
}

/** État des arbres de la classe active (`SelfState.skills`). */
export function treeStates(c: Pick<CharacterData, "job" | "jobs" | "skills">): { base: TreeState; evolution: TreeState | null } {
  const state = (tree: SkillTree): TreeState => ({
    levels: { ...c.skills[tree] },
    points: treeTotal(c, tree) - spentPoints(c.skills[tree]),
  });
  return { base: state("base"), evolution: isEvolution(c.job) ? state("evolution") : null };
}

/** Niveau appris d'une compétence par la classe active (l'attaque normale : 1). */
export function skillLevel(c: Pick<CharacterData, "skills">, skill: SkillId): number {
  if (skill === BASIC_ATTACK) return 1;
  return c.skills.base[skill] ?? c.skills.evolution[skill] ?? 0;
}

/** Compétences apprises de la classe active (niveau > 0), attaque normale comprise. */
export function knownSkills(c: Pick<CharacterData, "skills">): Array<{ skill: SkillDef; level: number }> {
  const out: Array<{ skill: SkillDef; level: number }> = [{ skill: SKILLS_BY_ID.get(BASIC_ATTACK)!, level: 1 }];
  for (const tree of [c.skills.base, c.skills.evolution]) {
    for (const [id, level] of Object.entries(tree)) {
      const skill = SKILLS_BY_ID.get(id);
      if (skill && level > 0) out.push({ skill, level: Math.min(level, skill.maxLevel) });
    }
  }
  return out;
}

/** Effets passifs des compétences apprises de la classe active (à leur niveau appris). */
export function passivesOf(c: Pick<CharacterData, "skills">): PassiveEffect[] {
  const out: PassiveEffect[] = [];
  for (const { skill, level } of knownSkills(c)) out.push(...skill.levels[level - 1]!.passives);
  return out;
}

export type LearnResult = "ok" | "invalid_skill" | "not_enough_points" | "skill_max" | "requirements";

/** Monte d'un niveau une compétence d'un arbre de la classe active (1 point). */
export function learnSkill(c: CharacterData, id: SkillId): LearnResult {
  const skill = SKILLS_BY_ID.get(id);
  if (!skill || skill.basic) return "invalid_skill";
  const tree = treeOf(skill, c.job);
  if (!tree) return "invalid_skill";
  const current = c.skills[tree][id] ?? 0;
  if (current >= skill.maxLevel) return "skill_max";
  if (treeTotal(c, tree) - spentPoints(c.skills[tree]) < 1) return "not_enough_points";
  if (!requirementsMet(skill, (r) => skillLevel(c, r))) return "requirements";
  c.skills[tree][id] = current + 1;
  return "ok";
}

/** Remet un arbre de la classe active à zéro (points rendus) ; l'ordre d'auto-combat oublie ses compétences. */
export function resetSkills(c: CharacterData, tree: SkillTree): "ok" | "invalid_skill" {
  if (tree === "evolution" && !isEvolution(c.job)) return "invalid_skill";
  c.skills[tree] = {};
  c.autoCombat.config.skillOrder = c.autoCombat.config.skillOrder.filter((id) => skillLevel(c, id) > 0);
  c.autoCombat.config.supportOrder = c.autoCombat.config.supportOrder.filter((id) => skillLevel(c, id) > 0);
  return "ok";
}

/** XP de métier de la classe active ; renvoie les niveaux de métier atteints. Plus rien au métier maximal. */
export function addJobXp(c: CharacterData, amount: number): number[] {
  const progress = (c.jobs[c.job] ??= { level: 1, xp: 0 });
  const reached: number[] = [];
  if (progress.level >= MAX_JOB_LEVEL) return reached;
  progress.xp += Math.max(0, Math.round(amount));
  while (progress.level < MAX_JOB_LEVEL && progress.xp >= jobXpToNext(c.job, progress.level)) {
    progress.xp -= jobXpToNext(c.job, progress.level);
    progress.level++;
    reached.push(progress.level);
  }
  if (progress.level >= MAX_JOB_LEVEL) progress.xp = 0;
  return reached;
}

/** Taille de l'inventaire : celle du jeu (2.16 : Dos de mule n'existe plus). */
export function inventorySlotsOf(_c?: Pick<CharacterData, "skills">): number {
  return config.player.inventorySlots;
}

/** Taille du chariot (2.16) : Chariot de la classe active, 0 sans. */
export function cartSlotsOf(c: Pick<CharacterData, "skills">): number {
  let n = 0;
  for (const p of passivesOf(c)) if (p.kind === "cart") n += p.slots;
  return n;
}

/** Chargement du chariot (2.16) : emplacements occupés, dans la limite de sa taille. */
export function cartLoad(c: Pick<CharacterData, "skills" | "cart">): number {
  return Math.min(c.cart.length, cartSlotsOf(c));
}

/** Classe de départ de la classe active. */
export function activeBase(c: Pick<CharacterData, "job">): BaseClass {
  return baseClassOf(c.job);
}

/** L'objet peut-il occuper cet emplacement ? */
export function slotFits(item: ItemInstance, slot: EquipSlot, job?: Job): boolean {
  const locs = item.equip?.locations ?? [];
  // Arme en main gauche (2.23) : emplacement du bouclier, pour les classes et armes de `DUAL_WIELD`.
  const type = item.equip?.weapon?.type;
  if (slot === "shield" && type) return !!job && DUAL_WIELD.jobs.includes(job) && DUAL_WIELD.weapons.includes(type);
  if (slot === "accessory_1" || slot === "accessory_2") return locs.includes("accessory");
  return locs.includes(slot);
}

/**
 * Retire de la classe active ce qu'elle ne peut plus porter (classe, type d'arme, niveau, emplacement) : vers
 * l'inventaire, sinon le coffre (qui peut alors dépasser sa taille). Renvoie le nombre d'objets retirés.
 */
export function dropUnwearable(c: CharacterData): number {
  let n = 0;
  for (const item of wornItems(c)) {
    const slots = EQUIP_SLOTS.filter((s) => c.equipment[s]?.uid === item.uid);
    if (canWear(c, item) === "ok" && slots.every((s) => slotFits(item, s, c.job))) continue;
    for (const s of slots) delete c.equipment[s];
    n++;
    if (wornByInactive(c, item.uid).length > 0) c.wardrobe.push(item);
    else if (c.inventory.length < inventorySlotsOf(c)) c.inventory.push(item);
    else c.storage.push(item);
  }
  // Bouclier ou arme de main gauche avec une arme à deux mains, ou arme de main gauche sans arme en main droite.
  if (c.equipment.shield && (twoHandedWeapon(c) || (offhandWeapon(c) && !c.equipment.weapon))) {
    const shield = c.equipment.shield;
    delete c.equipment.shield;
    n++;
    if (wornByInactive(c, shield.uid).length > 0) c.wardrobe.push(shield);
    else if (c.inventory.length < inventorySlotsOf(c)) c.inventory.push(shield);
    else c.storage.push(shield);
  }
  return n;
}
