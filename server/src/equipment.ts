/**
 * Règles pures de l'équipement (contrat 2.9) : instances, bonus totaux, raffinage, affixes de forge,
 * âmes, fabrication, recyclage. Aucune dépendance à la simulation ; le hasard est injecté.
 *
 * Mécaniques de Ragnarok pre-renewal (raffinage et forge, référence rAthena gardée hors du dépôt) ;
 * les affixes sont une mécanique à nous, voulue par le propriétaire du projet.
 */

import {
  AFFIXES,
  FORGE_ELEMENT_STONES,
  FORGE_STAR_ATK,
  REFINE,
  type Affix,
  type Job,
  type Element,
  type EquipInfo,
  type ItemDefId,
  type ItemInstance,
  type Rarity,
  type StatKey,
  JOB_WEAPONS,
  type StatusAilment,
} from "../../shared/protocol.ts";
import { ITEMS_BY_ID, equipmentDef, type EquipmentDef, type SoulDef } from "./content/items.ts";
import { baseMaterials, type RecipeDef } from "./content/recipes.ts";

export type Rng = () => number;

const RARITY_ORDER: readonly Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"];

/** État propre d'un équipement, sauvegardé (le reste se recalcule depuis la définition). */
export interface EquipState {
  refine: number;
  affixes: Affix[];
  /** Une entrée par emplacement d'âme (id de l'âme ou `null`). */
  souls: Array<ItemDefId | null>;
  /** Arme forgée sans emplacement : élément (pierre élémentaire), éclats d'étoile, forgeron. */
  element?: Element;
  stars?: number;
  crafter?: string;
}

export function equipState(item: ItemInstance): EquipState {
  const e = item.equip;
  return {
    refine: e?.refine ?? 0,
    affixes: e?.affixes.map((a) => ({ ...a })) ?? [],
    souls: e?.souls.map((s) => s?.def ?? null) ?? [],
    ...(e?.weapon?.element ? { element: e.weapon.element } : {}),
    ...(e?.weapon?.stars ? { stars: e.weapon.stars } : {}),
    ...(e?.weapon?.crafter ? { crafter: e.weapon.crafter } : {}),
  };
}

function addInto(into: Partial<Record<StatKey, number>>, from: Partial<Record<StatKey, number>> | undefined): void {
  if (!from) return;
  for (const [k, v] of Object.entries(from) as Array<[StatKey, number]>) if (v) into[k] = (into[k] ?? 0) + v;
}

/** ATK d'arme d'un objet, raffinage (hors bonus aléatoire au-delà du sûr) et éclats compris. */
export function weaponAtkOf(def: EquipmentDef, state: EquipState): number {
  if (!def.weapon) return 0;
  const table = REFINE.weapon[def.weapon.level];
  return def.weapon.atk + state.refine * table.atkPerLevel + FORGE_STAR_ATK[state.stars ?? 0]!;
}

/** Niveaux de raffinage au-delà du palier sûr (ATK aléatoire par coup). */
export function overRefine(def: EquipmentDef, refine: number): { levels: number; max: number } {
  if (!def.weapon) return { levels: 0, max: 0 };
  const t = REFINE.weapon[def.weapon.level];
  return { levels: Math.max(0, refine - t.safe), max: t.overBonusMax };
}

/** Bonus total : fixes + DEF (raffinage compris) + affixes + âmes ; sur une arme, `atk` = ATK d'arme. */
export function totalBonus(def: EquipmentDef, state: EquipState): Partial<Record<StatKey, number>> {
  const total: Partial<Record<StatKey, number>> = {};
  addInto(total, def.bonus);
  if (def.weapon) total.atk = (total.atk ?? 0) + weaponAtkOf(def, state);
  else {
    const def_ = (def.def ?? 0) + Math.round(state.refine * REFINE.armor.defPerLevel);
    if (def_) total.def = (total.def ?? 0) + def_;
  }
  for (const a of state.affixes) addInto(total, { [a.stat]: a.value });
  for (const s of state.souls) {
    const soul = s ? ITEMS_BY_ID.get(s) : undefined;
    if (soul?.kind === "soul") addInto(total, soul.effect.bonus);
  }
  return total;
}

/**
 * Coût de « Forger les affixes » : `20 × palier²` ◉ et les mêmes composants que la fabrication de la pièce, donc le
 * même temps de chasse (Gauthier, 19/12/2026 : 10 min au niveau 1, 2 h au niveau 30).
 */
export function affixCost(def: EquipmentDef): EquipInfo["affixCost"] {
  const materials = baseMaterials(def).map((m) => ({ item: m.item, name: ITEMS_BY_ID.get(m.item)?.name ?? m.item, quantity: m.quantity }));
  return { currency: 20 * def.tier * def.tier, materials };
}

/** Rareté d'un équipement : celle de son meilleur affixe. */
export function bestRarity(affixes: Affix[]): Rarity {
  let best = 0;
  for (const a of affixes) best = Math.max(best, RARITY_ORDER.indexOf(a.rarity));
  return RARITY_ORDER[best]!;
}

/** Instance complète d'un équipement à partir de sa définition et de son état. */
export function equipmentInstance(def: EquipmentDef, state: EquipState, uid: string): ItemInstance {
  const equip: EquipInfo = {
    locations: [...def.locations],
    jobs: [...def.jobs],
    minLevel: def.minLevel,
    tier: def.tier,
    bonus: { ...def.bonus },
    refine: state.refine,
    affixes: state.affixes.map((a) => ({ ...a })),
    souls: state.souls.map((s) => (s ? { def: s, name: ITEMS_BY_ID.get(s)?.name ?? s } : null)),
    total: totalBonus(def, state),
    affixCost: affixCost(def),
  };
  if (def.weapon) {
    equip.weapon = { type: def.weapon.type, level: def.weapon.level, atk: def.weapon.atk };
    if (state.element) equip.weapon.element = state.element;
    if (state.stars) equip.weapon.stars = state.stars;
    if (state.crafter) equip.weapon.crafter = state.crafter;
  }
  if (def.def) equip.def = def.def;
  const slotted = state.souls.length > 0;
  return {
    uid,
    def: def.id,
    name: def.name,
    kind: "equipment",
    rarity: bestRarity(state.affixes),
    quantity: 1,
    value: slotted ? def.value * 2 : def.value,
    equip,
  };
}

/** Recalcule une instance d'équipement après un changement d'état (raffinage, affixes, âmes). */
export function rebuild(item: ItemInstance, state: EquipState): ItemInstance {
  const def = equipmentDef(item.def);
  if (!def) return item;
  return equipmentInstance(def, state, item.uid);
}

/** Version neuve d'un équipement : sans emplacement, ou avec ceux du modèle (`slotted`). */
export function freshState(def: EquipmentDef, slotted: boolean): EquipState {
  return { refine: 0, affixes: [], souls: slotted ? Array.from({ length: def.slots }, () => null) : [] };
}

// ---------------------------------------------------------------------------
// Port
// ---------------------------------------------------------------------------

/** La classe peut-elle porter l'objet (liste de classes et type d'arme) ? */
export function jobCanWear(def: EquipmentDef, job: Job): boolean {
  if (!def.jobs.includes(job)) return false;
  if (def.weapon && !JOB_WEAPONS[job].includes(def.weapon.type)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Raffinage
// ---------------------------------------------------------------------------

export function refineTable(def: EquipmentDef): { safe: number; rates: readonly number[]; material: string; currency: number } {
  return def.weapon ? REFINE.weapon[def.weapon.level] : REFINE.armor;
}

/**
 * Tente de raffiner de `refine` à `refine + 1` : réussite, ou casse (au-delà du sûr).
 * `safeBonus` : paliers sûrs en plus (Forgeron, `SMITH_SAFE_REFINE_BONUS`).
 */
export function rollRefine(def: EquipmentDef, refine: number, rng: Rng, safeBonus = 0): "success" | "break" {
  if (refine < refineTable(def).safe + safeBonus) return "success";
  const rate = refineTable(def).rates[refine] ?? 0;
  return rng() * 100 < rate ? "success" : "break";
}

// ---------------------------------------------------------------------------
// Affixes
// ---------------------------------------------------------------------------

/** Unité d'un affixe par statistique (multipliée par la fourchette de la rareté et le palier). */
const AFFIX_UNIT: Partial<Record<StatKey, number>> = {
  str: 1, agi: 1, vit: 1, int: 1, dex: 1, luk: 1,
  atk: 3, matk: 3, hit: 2, flee: 2, crit: 10, aspdPct: 1, def: 1, mdef: 1, maxHpPct: 1,
};

/** Statistiques possibles : arme, ou protections et accessoires. */
const WEAPON_POOL: readonly StatKey[] = ["str", "agi", "dex", "int", "luk", "atk", "matk", "hit", "crit", "aspdPct"];
const ARMOR_POOL: readonly StatKey[] = ["str", "agi", "vit", "int", "dex", "luk", "def", "mdef", "maxHpPct", "flee"];

/** Fourchette d'un affixe par rareté, en unités (au palier 1). */
const AFFIX_RANGE: Record<Rarity, [number, number]> = {
  common: [1, 1],
  uncommon: [2, 2],
  rare: [3, 3],
  epic: [4, 5],
  legendary: [6, 7],
};

/** Multiplicateur de palier : ×1 au palier 1 … ×2 au palier 4. */
const TIER_SCALE = [1, 1, 4 / 3, 5 / 3, 2];

/**
 * Tire la rareté d'un affixe : chances de base `AFFIXES.rarityWeights`, les raretés rare et au-dessus
 * multipliées par `1 + 0,002 × (DEX + CHA)` (au plus ×1,5), prises sur les chances du commun.
 */
export function rollAffixRarity(dex: number, luk: number, rng: Rng): Rarity {
  const boost = Math.min(1.5, 1 + 0.002 * Math.max(0, dex + luk));
  const w = { ...AFFIXES.rarityWeights } as Record<Rarity, number>;
  let moved = 0;
  for (const r of ["rare", "epic", "legendary"] as const) {
    const extra = w[r] * (boost - 1);
    w[r] += extra;
    moved += extra;
  }
  w.common -= moved;
  let x = rng() * 100;
  for (const r of RARITY_ORDER) {
    x -= w[r];
    if (x < 0) return r;
  }
  return "common";
}

/** Tire un affixe pour cet objet, sur une statistique qu'il n'a pas déjà (`taken`). */
export function rollAffix(def: EquipmentDef, taken: readonly StatKey[], dex: number, luk: number, rng: Rng): Affix {
  const pool = (def.weapon ? WEAPON_POOL : ARMOR_POOL).filter((s) => !taken.includes(s));
  const stat = pool[Math.floor(rng() * pool.length)] ?? "str";
  const rarity = rollAffixRarity(dex, luk, rng);
  const [lo, hi] = AFFIX_RANGE[rarity];
  const units = lo + Math.floor(rng() * (hi - lo + 1));
  const value = Math.max(1, Math.round(units * (AFFIX_UNIT[stat] ?? 1) * TIER_SCALE[def.tier]!));
  return { stat, value, rarity };
}

/** Un objet ne passe qu'une fois à la forge d'affixes (règle de Gauthier, 16/12) : sans affixe, il le peut encore. */
export function canForgeAffixes(affixes: readonly Affix[]): boolean {
  return affixes.length === 0;
}

/** Nombre d'affixes d'un passage à la forge : 1 à `AFFIXES.max`, selon `AFFIXES.countWeights`. */
export function rollAffixCount(rng: Rng): number {
  let x = rng() * 100;
  for (let i = 0; i < AFFIXES.countWeights.length; i++) {
    x -= AFFIXES.countWeights[i]!;
    if (x < 0) return i + 1;
  }
  return 1;
}

/** « Forger les affixes » : tire de 1 à `AFFIXES.max` affixes d'un coup, sur des statistiques distinctes. */
export function forgeAffixes(def: EquipmentDef, dex: number, luk: number, rng: Rng): Affix[] {
  const out: Affix[] = [];
  const count = rollAffixCount(rng);
  for (let i = 0; i < count; i++) out.push(rollAffix(def, out.map((a) => a.stat), dex, luk, rng));
  return out;
}

// ---------------------------------------------------------------------------
// Âmes
// ---------------------------------------------------------------------------

const HEAD = ["head_top", "head_mid", "head_low"];

/** L'âme peut-elle s'enchâsser dans cet objet (même famille d'emplacement) ? */
export function soulFits(soul: SoulDef, def: EquipmentDef): boolean {
  if (HEAD.includes(soul.location)) return def.locations.some((l) => HEAD.includes(l));
  return def.locations.includes(soul.location);
}

// ---------------------------------------------------------------------------
// Fabrication
// ---------------------------------------------------------------------------

/**
 * Chance de réussite d'une fabrication, en %, sans le dé (forge de Ragnarok, sans niveau de classe ni
 * compétences de forgeron, remplacés par une maîtrise fixe de 25) : `25 + 0,2 × niveau + 0,1 × (DEX + CHA)
 * + bonus` ; bonus = {40, 20, 10} selon le niveau d'arme, ou {40, 20, 10, 0} selon le palier d'une armure ;
 * −25 avec une pierre élémentaire, −15 par éclat d'étoile. `skillPct` : compétences de fabrication (contrat 2.11).
 */
export function craftBaseChance(def: EquipmentDef, level: number, dex: number, luk: number, stars = 0, element = false, skillPct = 0): number {
  const bonus = def.weapon ? [0, 40, 20, 10][def.weapon.level]! : [0, 40, 20, 10, 0][def.tier]!;
  return 25 + 0.2 * level + 0.1 * (dex + luk) + bonus - 15 * stars - (element ? 25 : 0) + skillPct;
}

/** Chance réelle d'une tentative (dé de 1 à 10 compris), bornée à 1–100. */
export function rollCraftChance(
  def: EquipmentDef,
  level: number,
  dex: number,
  luk: number,
  stars: number,
  element: boolean,
  rng: Rng,
  skillPct = 0,
): number {
  const die = 1 + Math.floor(rng() * 10);
  return Math.min(100, Math.max(1, Math.round(craftBaseChance(def, level, dex, luk, stars, element, skillPct) + die)));
}

/**
 * La recette accepte-t-elle `stars` éclats d'étoile et cet élément ? (armes forgées sans emplacement seulement ;
 * l'élément doit avoir sa pierre dans `FORGE_ELEMENT_STONES`)
 */
export function recipeAccepts(recipe: RecipeDef, def: EquipmentDef, stars: number, element?: Element): boolean {
  if (!Number.isInteger(stars) || stars < 0 || stars > 3) return false;
  if (element !== undefined && !FORGE_ELEMENT_STONES[element]) return false;
  if (stars === 0 && element === undefined) return true;
  return !!def.weapon && !recipe.slotted;
}

/** Monnaie rendue par le recyclage de `quantity` unités. */
export function salvageValue(item: ItemInstance, quantity: number): number {
  return Math.floor(item.value / 2) * quantity;
}

/** Effets d'âmes des objets portés (hors bonus de stats, déjà dans `EquipInfo.total`), additionnés. */
export interface WornSoulEffects {
  hpRegenPct: number;
  slowImmune: boolean;
  damageVsRace: Record<string, number>;
  damageVsElement: Record<string, number>;
  reduceFromRace: Record<string, number>;
  reduceFromElement: Record<string, number>;
  grantSkills: Array<{ skill: string; level: number }>;
  /** Réduction de chance de subir chaque état, en % (contrat 2.12). */
  resist: Partial<Record<StatusAilment, number>>;
  /** États infligés en attaquant ou à l'attaquant quand on est frappé (contrat 2.12). */
  inflict: Array<{ ailment: StatusAilment; chancePct: number; on: "attack" | "hit_taken" }>;
}

export function wornSoulEffects(items: readonly ItemInstance[]): WornSoulEffects {
  const out: WornSoulEffects = { hpRegenPct: 0, slowImmune: false, damageVsRace: {}, damageVsElement: {}, reduceFromRace: {}, reduceFromElement: {}, grantSkills: [], resist: {}, inflict: [] };
  const add = (into: Record<string, number>, from?: Record<string, number>) => {
    for (const [k, v] of Object.entries(from ?? {})) into[k] = (into[k] ?? 0) + v;
  };
  for (const item of items) {
    for (const s of item.equip?.souls ?? []) {
      const soul = s ? ITEMS_BY_ID.get(s.def) : undefined;
      if (soul?.kind !== "soul") continue;
      const e = soul.effect;
      out.hpRegenPct += e.hpRegenPct ?? 0;
      if (e.slowImmune) out.slowImmune = true;
      add(out.damageVsRace, e.damageVsRace);
      add(out.damageVsElement, e.damageVsElement);
      add(out.reduceFromRace, e.reduceFromRace);
      add(out.reduceFromElement, e.reduceFromElement);
      if (e.grantSkill) out.grantSkills.push({ ...e.grantSkill });
      if (e.resist) out.resist[e.resist.ailment] = (out.resist[e.resist.ailment] ?? 0) + e.resist.pct;
      if (e.inflict) out.inflict.push({ ...e.inflict });
    }
  }
  return out;
}
