/**
 * Contenu PROVISOIRE du serveur factice : zone, types de monstres, compétences, objets.
 * Inventé pour les essais du client (inspiré librement de la mythologie nordique) ; ce n'est pas
 * le contenu du jeu, que le vrai serveur définira.
 */
import {
  AFFIXES,
  baseClassOf,
  JOBS,
  FORGE_STAR_ATK,
  REFINE,
  type Affix,
  type Element,
  type EquipInfo,
  type EquipLocation,
  type Recipe,
  type WeaponType,
  type ItemInstance,
  type MonsterTypeId,
  type MonsterTypeInfo,
  type Rarity,
  type HuntInfo,
  type HomunSkillInfo,
  type HomunSpecies,
  type HomunState,
  HOMUNCULUS,
  type Job,
  type SkillLevelInfo,
  type ShopOffer,
  type SkillInfo,
  type StatKey,
  type ZoneInfo,
} from "../../../shared/protocol";

// --- Zone -----------------------------------------------------------------------

/** Bordure de murs, quelques bosquets et un mur en L, générés de façon déterministe. */
export function makeZone(): ZoneInfo {
  const width = 48;
  const height = 36;
  const tiles: number[][] = [];
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    for (let x = 0; x < width; x++) {
      const border = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      const nearSpawn = Math.abs(x - SPAWN.x) < 4 && Math.abs(y - SPAWN.y) < 4;
      row.push(border || (!nearSpawn && rand() < 0.06) ? 1 : 0);
    }
    tiles.push(row);
  }
  for (let x = 8; x < 17; x++) tiles[8]![x] = 1;
  for (let y = 8; y < 15; y++) tiles[y]![8] = 1;
  for (let y = 18; y < 30; y++) tiles[y]![30] = 1;
  const monsterTypes = MONSTER_TYPES.map((t) => ({
    id: t.id,
    name: t.name,
    minLevel: t.minLevel,
    maxLevel: t.maxLevel,
    level: t.minLevel,
    ...t.traits,
    mvp: false,
    escort: false,
    hunt: mockHunt(t),
  }));
  return { id: "oree-myrkvid", name: "Orée de Myrkvid (factice)", width, height, tiles, monsterTypes, bosses: [] };
}

export const SPAWN = { x: 24.5, y: 18.5 };

// --- Monstres -----------------------------------------------------------------

export interface MonsterType {
  id: MonsterTypeId;
  name: string;
  minLevel: number;
  maxLevel: number;
  count: number;
  /** Zone d'apparition (centre, rayon en tuiles). */
  area: { x: number; y: number; r: number };
  /** Matériau lâché. */
  material: { def: string; name: string; rarity: Rarity };
  soul: { def: string; name: string; rarity: Rarity };
  /** Élément, race, taille et comportement (contrat 2.8). */
  traits: Pick<MonsterTypeInfo, "element" | "elementLevel" | "race" | "size" | "aggressive" | "assist" | "immobile" | "boss">;
}

const PASSIVE = { aggressive: false, assist: false, immobile: false, boss: false };

export const MONSTER_TYPES: MonsterType[] = [
  {
    id: "moss_imp",
    name: "Lutin des mousses",
    minLevel: 1,
    maxLevel: 3,
    count: 8,
    area: { x: 18, y: 22, r: 9 },
    material: { def: "mat_bark", name: "Écorce noueuse", rarity: "common" },
    soul: { def: "soul_moss_imp", name: "Âme de lutin des mousses", rarity: "rare" },
    traits: { element: "earth", elementLevel: 1, race: "plant", size: "small", ...PASSIVE },
  },
  {
    id: "pale_draugr",
    name: "Draugr pâle",
    minLevel: 3,
    maxLevel: 5,
    count: 6,
    area: { x: 36, y: 10, r: 8 },
    material: { def: "mat_grave_dust", name: "Poussière de tertre", rarity: "uncommon" },
    soul: { def: "soul_pale_draugr", name: "Âme de draugr pâle", rarity: "epic" },
    traits: { element: "undead", elementLevel: 1, race: "undead", size: "medium", ...PASSIVE, aggressive: true },
  },
  {
    id: "ash_wolf",
    name: "Loup de cendre",
    minLevel: 4,
    maxLevel: 7,
    count: 5,
    area: { x: 38, y: 27, r: 7 },
    material: { def: "mat_ash_fang", name: "Croc de cendre", rarity: "uncommon" },
    soul: { def: "soul_ash_wolf", name: "Âme de loup de cendre", rarity: "epic" },
    traits: { element: "fire", elementLevel: 1, race: "brute", size: "medium", ...PASSIVE, assist: true },
  },
  {
    id: "rime_boar",
    name: "Sanglier de givre",
    minLevel: 6,
    maxLevel: 9,
    count: 4,
    area: { x: 10, y: 6, r: 5 },
    material: { def: "mat_rime_shard", name: "Éclat de givre", rarity: "rare" },
    soul: { def: "soul_rime_boar", name: "Âme de sanglier de givre", rarity: "legendary" },
    traits: { element: "water", elementLevel: 2, race: "brute", size: "large", ...PASSIVE },
  },
];

export function monsterStats(level: number) {
  return { maxHp: 30 + 16 * level, attack: 3 + 2 * level, defense: Math.floor(level / 2), flee: level + Math.floor(level / 2), xp: 10 + 7 * level };
}

// --- Compétences ----------------------------------------------------------------

/** Effet d'une compétence dans le factice. */
export interface SkillEffect {
  /** Multiplicateur de dégâts (ATK ou MATK selon `scales`). */
  damage?: number;
  /** Soin : multiplicateur du soin de base (niveau et INT). */
  heal?: number;
  scales?: "attack" | "power";
  /** Rayon d'effet autour de la cible (dégâts de zone). */
  area?: number;
  /** Renfort : stat en plus pendant `durationMs` (liste de soutien). */
  buff?: { stat: "atk" | "def" | "flee" | "hit"; amount: number; durationMs: number };
}

type MockSkill = Omit<SkillInfo, "levels" | "requires" | "maxLevel"> & {
  range: number;
  cooldownMs: number;
  castMs?: number;
  area?: SkillLevelInfo["area"];
  effect: SkillEffect;
  requires?: SkillInfo["requires"];
};

/**
 * Compétences du factice (contrat 2.11) : l'attaque normale, puis quelques compétences par arbre (classes de
 * départ et quelques évolutions), à 5 niveaux. Plus court que le vrai contenu du serveur, même règle : une classe
 * utilise l'arbre de sa classe de départ et, pour une évolution, le sien.
 */
const SKILL_SOURCES: MockSkill[] = [
  { id: "attack", name: "Attaque", tree: null, range: 1.6, cooldownMs: 0, target: "enemy", basic: true, effect: { damage: 1, scales: "attack" } },
  // Gardien, Rempart, Fils du tonnerre
  { id: "guard_bash", name: "Coup de bouclier", tree: "guardian", range: 1.6, cooldownMs: 2000, target: "enemy", effect: { damage: 1.3, scales: "attack" } },
  { id: "guard_vow", name: "Serment de braise", tree: "guardian", range: 0, cooldownMs: 3000, target: "self", support: true, effect: { buff: { stat: "def", amount: 10, durationMs: 30000 } } },
  { id: "guard_oak", name: "Endurance du chêne", tree: "guardian", range: 0, cooldownMs: 15000, target: "self", effect: { heal: 4 } },
  { id: "guard_rune", name: "Rune de garde", tree: "bulwark", range: 0, cooldownMs: 25000, target: "self", effect: { heal: 8 }, requires: [{ skill: "guard_bash", level: 3 }] },
  { id: "guard_whirl", name: "Tourbillon", tree: "thunder", range: 2, cooldownMs: 8000, target: "enemy", area: { radius: 2.5, center: "self" }, effect: { damage: 1.2, scales: "attack", area: 2.5 } },
  // Archer, Chasseur
  { id: "strike_arrow", name: "Flèche de frêne", tree: "archer", range: 6, cooldownMs: 2000, target: "enemy", effect: { damage: 1.5, scales: "attack" } },
  { id: "archer_focus", name: "Concentration de Skaði", tree: "archer", range: 0, cooldownMs: 3000, target: "self", support: true, effect: { buff: { stat: "hit", amount: 15, durationMs: 30000 } } },
  { id: "strike_pierce", name: "Tir perçant", tree: "hunter", range: 7, cooldownMs: 6000, target: "enemy", effect: { damage: 2.2, scales: "attack" } },
  // Mage, Runiste
  { id: "mage_bolt", name: "Rune de feu", tree: "mage", range: 6, cooldownMs: 1000, castMs: 700, target: "enemy", damage: "magic", element: "fire", effect: { damage: 1, scales: "power" } },
  { id: "strike_rain", name: "Pluie de runes", tree: "runecaster", range: 6, cooldownMs: 9000, castMs: 1500, target: "enemy", area: { radius: 2.5, center: "target" }, effect: { damage: 1.1, scales: "power", area: 2.5 } },
  // Acolyte, Völva, Valkyrie
  { id: "support_spark", name: "Étincelle", tree: "support", range: 5, cooldownMs: 1100, target: "enemy", damage: "magic", effect: { damage: 1, scales: "power" } },
  { id: "support_bless", name: "Souffle d'Eir", tree: "support", range: 5, cooldownMs: 3000, target: "ally", support: true, effect: { buff: { stat: "atk", amount: 8, durationMs: 30000 } } },
  { id: "support_mend", name: "Sève guérisseuse", tree: "support", range: 5, cooldownMs: 3500, castMs: 1000, target: "ally", effect: { heal: 3 } },
  { id: "support_ward", name: "Bénédiction d'Eir", tree: "volva", range: 0, cooldownMs: 12000, target: "self", effect: { heal: 5 } },
  { id: "support_skogul", name: "Frappe de Skögul", tree: "valkyrie", range: 1.6, cooldownMs: 1000, target: "enemy", effect: { damage: 1.3, scales: "attack" } },
  // Voleur, Marchand
  { id: "thief_bite", name: "Morsure de vipère", tree: "thief", range: 1.6, cooldownMs: 1500, target: "enemy", effect: { damage: 1.4, scales: "attack" } },
  { id: "gold_strike", name: "Frappe dorée", tree: "merchant", range: 1.6, cooldownMs: 2000, target: "enemy", effect: { damage: 1.8, scales: "attack" } },
  { id: "ember_wheel", name: "Roue de braise", tree: "merchant", range: 1.6, cooldownMs: 3000, target: "enemy", effect: { damage: 1.5, scales: "attack" } },
  // Chariot (2.16) : 10 emplacements par niveau (voir `cartSize` du factice).
  { id: "pushcart", name: "Chariot", tree: "merchant", range: 0, cooldownMs: 0, target: "passive", effect: {} },
];

/** Description chiffrée générée depuis l'effet, au niveau `lv`. */
function describe(e: SkillEffect, lv: number): string {
  const parts: string[] = [];
  if (e.damage) parts.push(`Inflige ${Math.round(e.damage * (90 + 10 * lv))} % ${e.scales === "power" ? "de la MATK" : "de l'ATK"}${e.area ? ` autour de la cible (rayon ${e.area})` : ""}.`);
  if (e.heal) parts.push(`Rend ${e.heal + lv - 1} × le soin de base (niveau et INT) en PV.`);
  if (e.buff) parts.push(`+${e.buff.amount + lv - 1} ${e.buff.stat.toUpperCase()} pendant ${e.buff.durationMs / 1000} s.`);
  if (parts.length === 0) parts.push(`Effet passif (niveau ${lv}).`);
  return parts.join(" ");
}

export const SKILLS: (SkillInfo & { effect: SkillEffect })[] = SKILL_SOURCES.map(({ range, cooldownMs, castMs, area, effect, requires, ...s }) => {
  const maxLevel = s.basic ? 1 : 5;
  const levels: SkillLevelInfo[] = Array.from({ length: maxLevel }, (_, i) => ({
    description: s.basic ? "Attaque normale, au rythme de l'ASPD." : describe(effect, i + 1),
    range,
    cooldownMs,
    castMs: castMs ?? 0,
    afterCastMs: s.basic || s.target === "passive" ? 0 : 500,
    ...(area ? { area } : {}),
  }));
  return { ...s, maxLevel, requires: requires ?? [], levels, effect };
});

/** Données d'un niveau d'une compétence du factice (niveau 1 au minimum). */
export function skillLevel(s: SkillInfo, level: number): SkillLevelInfo {
  return s.levels[Math.min(s.levels.length, Math.max(1, level)) - 1]!;
}

export function skillInfo(s: (typeof SKILLS)[number]): SkillInfo {
  const { effect: _effect, ...info } = s;
  return info;
}

/** Arbre (`base`/`evolution`) d'une compétence pour une classe, ou `null` si elle ne lui sert pas. */
export function treeOf(s: SkillInfo, job: Job): "base" | "evolution" | null {
  if (s.tree === null) return null;
  if (s.tree === baseClassOf(job)) return "base";
  return s.tree === job && job !== baseClassOf(job) ? "evolution" : null;
}

export function usableBy(s: SkillInfo, job: Job): boolean {
  return !!s.basic || treeOf(s, job) !== null;
}

/** Paliers de chasse du factice : cycles courts (20 victoires, +25 %) pour les voir tomber vite. */
export function mockHunt(t: MonsterType): HuntInfo {
  return {
    cycle: 20,
    cycleGrowth: 1.25,
    tiers: [
      { at: 0.25, reward: { kind: "item", item: ALLOY.def, name: ALLOY.name, rarity: ALLOY.rarity, quantity: 1 } },
      { at: 0.5, reward: { kind: "currency", amount: 35 * t.minLevel } },
      { at: 0.75, reward: { kind: "huntCurrency", amount: t.minLevel + 2 } },
      { at: 1, reward: { kind: "item", item: t.soul.def, name: t.soul.name, rarity: t.soul.rarity, quantity: 1 } },
    ],
  };
}

export const ALLOY = { def: "alloy", name: "Alliage", rarity: "rare" as Rarity };

// --- Objets (contrat 2.9 : dix emplacements, objets fixes, raffinage, affixes, âmes) -------------

export interface EquipmentDef {
  def: string;
  name: string;
  locations: EquipLocation[];
  jobs: Job[];
  minLevel: number;
  tier: number;
  bonus: Partial<Record<StatKey, number>>;
  weapon?: { type: WeaponType; level: 1 | 2 | 3 | 4; atk: number };
  def_?: number;
  slots: number;
  value: number;
}

const ALL: Job[] = [...JOBS];

export const EQUIPMENT: EquipmentDef[] = [
  { def: "eq_ash_sword", name: "Épée de frêne", locations: ["weapon"], jobs: ["guardian", "bulwark", "thunder", "valkyrie", "thief", "vargr", "merchant"], minLevel: 1, tier: 1, bonus: {}, weapon: { type: "sword_1h", level: 1, atk: 25 }, slots: 3, value: 50 },
  { def: "eq_ash_axe", name: "Hache de frêne", locations: ["weapon"], jobs: ["guardian", "thunder", "merchant", "smith"], minLevel: 1, tier: 1, bonus: {}, weapon: { type: "axe_2h", level: 1, atk: 60 }, slots: 2, value: 80 },
  { def: "eq_yew_bow", name: "Arc d'if", locations: ["weapon"], jobs: ["archer", "hunter", "skald", "thief", "vargr"], minLevel: 1, tier: 1, bonus: { dex: 1 }, weapon: { type: "bow", level: 1, atk: 20 }, slots: 2, value: 60 },
  { def: "eq_rowan_staff", name: "Bâton de sorbier", locations: ["weapon"], jobs: ["mage", "runecaster", "vitki", "support", "volva"], minLevel: 1, tier: 1, bonus: { matkPct: 15 }, weapon: { type: "staff", level: 1, atk: 15 }, slots: 3, value: 40 },
  { def: "eq_linden_buckler", name: "Rondache de tilleul", locations: ["shield"], jobs: ["guardian", "bulwark", "valkyrie", "volva", "support", "thief", "merchant"], minLevel: 1, tier: 1, bonus: {}, def_: 2, slots: 1, value: 30 },
  { def: "eq_hide_cap", name: "Casque de cuir", locations: ["head_top"], jobs: ALL, minLevel: 1, tier: 1, bonus: {}, def_: 2, slots: 1, value: 40 },
  { def: "eq_bone_mask", name: "Masque d'os", locations: ["head_mid", "head_low"], jobs: ALL, minLevel: 1, tier: 1, bonus: { int: 1 }, slots: 0, value: 30 },
  { def: "eq_ring_mail", name: "Broigne d'anneaux", locations: ["armor"], jobs: ALL, minLevel: 1, tier: 1, bonus: {}, def_: 4, slots: 1, value: 90 },
  { def: "eq_wool_cloak", name: "Cape de laine", locations: ["garment"], jobs: ALL, minLevel: 1, tier: 1, bonus: {}, def_: 1, slots: 1, value: 30 },
  { def: "eq_heath_boots", name: "Bottes de lande", locations: ["shoes"], jobs: ALL, minLevel: 1, tier: 1, bonus: { agi: 1 }, def_: 1, slots: 1, value: 35 },
  { def: "eq_rune_ring", name: "Anneau runique", locations: ["accessory"], jobs: ALL, minLevel: 1, tier: 1, bonus: { int: 1, dex: 1 }, slots: 1, value: 60 },
];

/** Arme de départ de chaque classe dans le factice. */
export function starterWeapon(job: Job): EquipmentDef {
  return EQUIPMENT.find((e) => e.weapon && e.jobs.includes(job))!;
}

/** Âmes du factice : emplacement, description, bonus. */
export const SOULS: Record<string, { location: EquipLocation; description: string; bonus: Partial<Record<StatKey, number>> }> = {
  soul_moss_imp: { location: "armor", description: "Armure : CHA +2.", bonus: { luk: 2 } },
  soul_pale_draugr: { location: "shoes", description: "Chaussures : PV max +10 %.", bonus: { maxHpPct: 10 } },
  soul_ash_wolf: { location: "weapon", description: "Arme : ATK +5.", bonus: { atk: 5 } },
  soul_rime_boar: { location: "accessory", description: "Accessoire : DEX +3.", bonus: { dex: 3 } },
};

export interface MockEquipState {
  refine: number;
  affixes: Affix[];
  souls: Array<string | null>;
  stars?: number;
  element?: Element;
  crafter?: string;
}

/** Composants d'une recette du factice : matériau des monstres et monnaie. */
export const RECIPE_MATERIALS: Array<{ item: string; name: string; quantity: number }> = [
  { item: "mat_bark", name: "Écorce noueuse", quantity: 3 },
];
export const POTION = {
  def: "cons_sap_potion",
  name: "Potion de sève",
  rarity: "common" as Rarity,
  healPct: 0.4,
  cooldownMs: 8000,
  /** Durée du soin, en ms : une seule potion de PV à la fois. */
  healMs: 60_000,
  description: "Rend 40 % des PV max en 60 s. Recharge des potions : 8 s.",
};

/** Boutique du factice : une seule potion, pour essayer l'achat. */
export const SHOP: ShopOffer[] = [{ item: POTION.def, name: POTION.name, description: POTION.description, price: 15, minLevel: 1 }];

/** Monnaie de départ d'un personnage du factice (pour essayer la boutique sans chasser). */
export const START_CURRENCY = 120;

let uidSeq = 1;
export function newUid(): string {
  return `it${uidSeq++}`;
}

function addInto(into: Partial<Record<StatKey, number>>, from: Partial<Record<StatKey, number>> | undefined): void {
  for (const [k, v] of Object.entries(from ?? {}) as Array<[StatKey, number]>) into[k] = (into[k] ?? 0) + v;
}

/** Équipement à partir de sa définition et de son état (raffinage, affixes, âmes). */
export function makeEquipment(def: EquipmentDef, state: MockEquipState = { refine: 0, affixes: [], souls: [] }, uid = newUid()): ItemInstance {
  const total: Partial<Record<StatKey, number>> = { ...def.bonus };
  if (def.weapon) total.atk = (total.atk ?? 0) + def.weapon.atk + state.refine * REFINE.weapon[def.weapon.level].atkPerLevel + FORGE_STAR_ATK[state.stars ?? 0]!;
  else if (def.def_ || state.refine) total.def = (total.def ?? 0) + (def.def_ ?? 0) + Math.round(state.refine * REFINE.armor.defPerLevel);
  for (const a of state.affixes) addInto(total, { [a.stat]: a.value });
  for (const s of state.souls) if (s) addInto(total, SOULS[s]?.bonus);
  let best = 0;
  const ranks: Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"];
  for (const a of state.affixes) best = Math.max(best, ranks.indexOf(a.rarity));
  const equip: EquipInfo = {
    locations: [...def.locations],
    jobs: [...def.jobs],
    minLevel: def.minLevel,
    tier: def.tier,
    bonus: { ...def.bonus },
    refine: state.refine,
    affixes: state.affixes.map((a) => ({ ...a })),
    souls: state.souls.map((s) => (s ? { def: s, name: SOUL_NAMES[s] ?? s } : null)),
    total,
    affixCost: { currency: 20 * def.tier * def.tier, materials: [{ item: "mat_bark", name: "Écorce noueuse", quantity: 2 }] },
  };
  if (def.weapon) {
    equip.weapon = { ...def.weapon };
    if (state.element) equip.weapon.element = state.element;
    if (state.stars) equip.weapon.stars = state.stars;
    if (state.crafter) equip.weapon.crafter = state.crafter;
  }
  if (def.def_) equip.def = def.def_;
  return { uid, def: def.def, name: def.name, kind: "equipment", rarity: ranks[best]!, quantity: 1, value: state.souls.length > 0 ? def.value * 2 : def.value, equip };
}

/** État d'un équipement existant. */
export function equipStateOf(item: ItemInstance): MockEquipState {
  const e = item.equip!;
  return {
    refine: e.refine,
    affixes: e.affixes.map((a) => ({ ...a })),
    souls: e.souls.map((s) => s?.def ?? null),
    ...(e.weapon?.stars ? { stars: e.weapon.stars } : {}),
    ...(e.weapon?.element ? { element: e.weapon.element } : {}),
    ...(e.weapon?.crafter ? { crafter: e.weapon.crafter } : {}),
  };
}

/** Noms des âmes (pour les emplacements d'âme). */
export const SOUL_NAMES: Record<string, string> = {};

/** Recettes du factice : chaque équipement, ordinaire et à emplacements (composant de boss factice). */
export function makeRecipes(level: number, dex: number, luk: number): Recipe[] {
  return EQUIPMENT.flatMap((def) => {
    const bonus = def.weapon ? [0, 40, 20, 10][def.weapon.level]! : [0, 40, 20, 10, 0][def.tier]!;
    const baseChance = Math.round(25 + 0.2 * level + 0.1 * (dex + luk) + bonus);
    const normal: Recipe = {
      id: def.def,
      item: makeEquipment(def, undefined, `recipe:${def.def}`),
      materials: RECIPE_MATERIALS.map((m) => ({ ...m })),
      currency: Math.max(1, Math.round(def.value / 4)),
      minLevel: def.minLevel,
      slotted: false,
      baseChance,
    };
    if (def.slots === 0) return [normal];
    const slotted: Recipe = {
      ...normal,
      id: `${def.def}+slots`,
      item: makeEquipment(def, { refine: 0, affixes: [], souls: Array.from({ length: def.slots }, () => null) }, `recipe:${def.def}+slots`),
      materials: [...normal.materials, { item: "mock_boss_core", name: "Cœur de boss (factice)", quantity: 1 }],
      currency: normal.currency * 2,
      slotted: true,
    };
    return [normal, slotted];
  });
}

/** Affixe aléatoire du factice (rareté 60/25/10/4/1 %). */
export function rollAffix(def: EquipmentDef, taken: readonly StatKey[], rand = Math.random): Affix {
  const pool = ((def.weapon ? ["str", "agi", "dex", "int", "luk", "atk", "hit", "crit"] : ["str", "agi", "vit", "int", "dex", "luk", "def", "flee"]) as StatKey[]).filter(
    (s) => !taken.includes(s),
  );
  const stat = pool[Math.floor(rand() * pool.length)] ?? "str";
  let r = rand() * 100;
  let rarity: Rarity = "common";
  for (const [k, w] of Object.entries(AFFIXES.rarityWeights) as Array<[Rarity, number]>) {
    if ((r -= w) < 0) {
      rarity = k;
      break;
    }
  }
  const units = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 6 }[rarity];
  return { stat, value: units * (stat === "atk" ? 3 : stat === "crit" ? 10 : 1), rarity };
}

export function makeStack(def: string, name: string, kind: ItemInstance["kind"], rarity: Rarity, quantity: number): ItemInstance {
  const item: ItemInstance = { uid: newUid(), def, name, kind, rarity, quantity, value: kind === "soul" ? 500 : def === POTION.def ? 15 : 10 };
  if (def === POTION.def) item.description = POTION.description;
  const soul = SOULS[def];
  if (soul) {
    SOUL_NAMES[def] = name;
    item.description = soul.description;
    item.soul = { location: soul.location, description: soul.description };
  }
  return item;
}

for (const t of MONSTER_TYPES) SOUL_NAMES[t.soul.def] = t.soul.name;

// --- Homoncule (contrat 2.21) ------------------------------------------------------

/** Deux compétences par espèce (la seconde ultime), pour essayer la fenêtre de l'homoncule. */
export const HOMUN_SKILLS: HomunSkillInfo[] = (
  [
    ["eir", "Mains d'Eir", "Bénédiction d'Eir"],
    ["mokkur", "Peau d'argile", "Fureur du géant"],
    ["hrafn", "Vol du corbeau", "Piqué de Huginn"],
    ["glod", "Braise vive", "Brasier de Surt"],
  ] as Array<[HomunSpecies, string, string]>
).flatMap(([species, first, ultimate]) => [
  { id: `${species}_a`, name: first, species, maxLevel: 5, levels: [1, 2, 3, 4, 5].map((l) => `Niveau ${l} : effet ×${l}`) },
  { id: `${species}_u`, name: ultimate, species, maxLevel: 3, ultimate: true as const, requires: { skill: `${species}_a`, level: 1 }, levels: [1, 2, 3].map((l) => `Niveau ${l} : ultime ×${l}`) },
]);

/** Homoncule factice : stats grossières, croissance linéaire. */
export function mockHomun(species: HomunSpecies, level = 1, evolved = false): HomunState {
  const maxHp = 60 + level * 18;
  return {
    species,
    name: HOMUNCULUS.names[species][evolved ? 1 : 0],
    evolved,
    level,
    xp: 0,
    xpToNext: level >= HOMUNCULUS.maxLevel ? 0 : 40 * level,
    hp: maxHp,
    maxHp,
    dead: false,
    summoned: true,
    hunger: 60,
    intimacy: HOMUNCULUS.intimacyStart,
    skillPoints: Math.floor(level / HOMUNCULUS.skillPointEvery),
    skills: {},
    stats: { str: 10 + level, agi: 10 + level, vit: 10 + level, int: 10 + level, dex: 10 + level, luk: 10, atk: 20 + level * 3, matk: 15 + level * 3, def: 5, mdef: 5, hit: 20 + level, flee: 20 + level, attackDelayMs: 1200 },
  };
}
