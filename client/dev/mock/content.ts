/**
 * Contenu PROVISOIRE du serveur factice : zone, types de monstres, compétences, objets.
 * Inventé pour les essais du client (inspiré librement de la mythologie nordique) ; ce n'est pas
 * le contenu du jeu, que le vrai serveur définira.
 */
import {
  BUILD_ROLE,
  type EquipSlot,
  type ItemInstance,
  type MonsterTypeId,
  type MonsterTypeInfo,
  type Rarity,
  type HuntInfo,
  type Build,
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
    hunt: mockHunt(t),
  }));
  return { id: "oree-myrkvid", name: "Orée de Myrkvid (factice)", width, height, tiles, monsterTypes };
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
}

/**
 * Compétences du factice : un tronc commun par rôle (`build: null`) et quelques compétences par build.
 * Plus court que le vrai contenu du serveur, mais même règle : un build utilise les siennes et le
 * tronc commun de son rôle.
 */
const SKILL_SOURCES: (Omit<SkillInfo, "description" | "castMs"> & { effect: SkillEffect })[] = [
  // Gardien : tronc commun
  { id: "guard_strike", name: "Coup de hache", role: "guardian", build: null, unlockLevel: 1, range: 1.6, cooldownMs: 900, target: "enemy", effect: { damage: 1, scales: "attack" } },
  { id: "guard_oak", name: "Endurance du chêne", role: "guardian", build: null, unlockLevel: 3, range: 0, cooldownMs: 15000, target: "self", effect: { heal: 4 } },
  // Rempart
  { id: "guard_bash", name: "Coup de bouclier", role: "guardian", build: "bulwark", unlockLevel: 1, range: 1.6, cooldownMs: 5000, target: "enemy", effect: { damage: 1.8, scales: "attack" } },
  { id: "guard_rune", name: "Rune de garde", role: "guardian", build: "bulwark", unlockLevel: 8, range: 0, cooldownMs: 25000, target: "self", effect: { heal: 8 } },
  // Fils du tonnerre
  { id: "guard_whirl", name: "Tourbillon", role: "guardian", build: "thunder", unlockLevel: 1, range: 2, cooldownMs: 8000, target: "enemy", area: { radius: 2.5, center: "self" }, effect: { damage: 1.2, scales: "attack", area: 2.5 } },
  { id: "guard_leap", name: "Bond du bélier", role: "guardian", build: "thunder", unlockLevel: 8, range: 5, cooldownMs: 10000, target: "enemy", effect: { damage: 2, scales: "attack" } },
  // Attaquant : tronc commun
  { id: "strike_arrow", name: "Flèche de frêne", role: "striker", build: null, unlockLevel: 1, range: 6, cooldownMs: 1000, target: "enemy", effect: { damage: 1, scales: "attack" } },
  // Chasseur d'Ullr
  { id: "strike_pierce", name: "Tir perçant", role: "striker", build: "hunter", unlockLevel: 1, range: 7, cooldownMs: 6000, target: "enemy", effect: { damage: 2.2, scales: "attack" } },
  // Runiste
  { id: "strike_rain", name: "Pluie de runes", role: "striker", build: "runecaster", unlockLevel: 1, range: 6, cooldownMs: 9000, target: "enemy", area: { radius: 2.5, center: "target" }, effect: { damage: 1.1, scales: "power", area: 2.5 } },
  // Soutien : tronc commun
  { id: "support_spark", name: "Étincelle", role: "support", build: null, unlockLevel: 1, range: 5, cooldownMs: 1100, target: "enemy", effect: { damage: 1, scales: "power" } },
  { id: "support_mend", name: "Sève guérisseuse", role: "support", build: null, unlockLevel: 1, range: 5, cooldownMs: 3500, target: "ally", effect: { heal: 3 } },
  // Völva
  { id: "support_ward", name: "Bénédiction d'Eir", role: "support", build: "volva", unlockLevel: 4, range: 0, cooldownMs: 12000, target: "self", effect: { heal: 5 } },
  // Valkyrie
  { id: "support_skogul", name: "Frappe de Skögul", role: "support", build: "valkyrie", unlockLevel: 1, range: 1.6, cooldownMs: 1000, target: "enemy", effect: { damage: 1.3, scales: "attack" } },
];

/** Description chiffrée générée depuis l'effet (contrat 2.1). */
function describe(e: SkillEffect): string {
  const parts: string[] = [];
  if (e.damage) parts.push(`Inflige ${Math.round(e.damage * 100)} % ${e.scales === "power" ? "de la MATK" : "de l'ATK"}${e.area ? ` autour de la cible (rayon ${e.area})` : ""}.`);
  if (e.heal) parts.push(`Rend ${e.heal} × le soin de base (niveau et INT) en PV.`);
  return parts.join(" ");
}

/** Attaques normales (au rythme de l'ASPD) et incantations du factice (contrat 2.7). */
const BASIC = new Set(["guard_strike", "strike_arrow", "support_spark"]);
const CAST_MS: Record<string, number> = { strike_rain: 1500, support_mend: 1000 };

export const SKILLS: (SkillInfo & { effect: SkillEffect })[] = SKILL_SOURCES.map((s) => ({
  ...s,
  castMs: CAST_MS[s.id] ?? 0,
  ...(BASIC.has(s.id) ? { basic: true } : {}),
  description: describe(s.effect),
}));

export function skillInfo(s: (typeof SKILLS)[number]): SkillInfo {
  const { effect: _effect, ...info } = s;
  return info;
}

/** Vrai si la compétence sert au build (la sienne ou le tronc commun de son rôle). */
export function usableBy(s: SkillInfo, build: Build): boolean {
  return s.build === null ? s.role === BUILD_ROLE[build] : s.build === build;
}

export function defaultSkillOrder(build: Build): string[] {
  return SKILLS.filter((s) => usableBy(s, build)).map((s) => s.id);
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

export const ALLOY = { def: "mock_alloy", name: "Alliage", rarity: "rare" as Rarity };

// --- Objets ------------------------------------------------------------------------

export interface EquipmentDef {
  def: string;
  name: string;
  slot: EquipSlot;
  base: Partial<Record<StatKey, number>>;
}

export const EQUIPMENT: EquipmentDef[] = [
  { def: "eq_ash_axe", name: "Hache de frêne", slot: "weapon", base: { atk: 15 } },
  { def: "eq_yew_bow", name: "Arc d'if", slot: "weapon", base: { atk: 12, dex: 1 } },
  { def: "eq_hide_cap", name: "Casque de cuir", slot: "head", base: { def: 2, maxHp: 10 } },
  { def: "eq_ring_mail", name: "Broigne d'anneaux", slot: "body", base: { def: 4, maxHp: 20 } },
  { def: "eq_horn_gloves", name: "Gants de corne", slot: "hands", base: { str: 1, def: 1 } },
  { def: "eq_heath_boots", name: "Bottes de lande", slot: "feet", base: { def: 1, agi: 1 } },
  { def: "eq_rune_ring", name: "Anneau runique", slot: "accessory", base: { int: 2, matk: 5 } },
];

export const POTION = {
  def: "cons_sap_potion",
  name: "Potion de sève",
  rarity: "common" as Rarity,
  healPct: 0.4,
  cooldownMs: 8000,
  description: "Rend 40 % des PV max. Recharge des potions : 8 s.",
};

/** Boutique du factice : une seule potion, pour essayer l'achat. */
export const SHOP: ShopOffer[] = [{ item: POTION.def, name: POTION.name, description: POTION.description, price: 15, minLevel: 1 }];

/** Monnaie de départ d'un personnage du factice (pour essayer la boutique sans chasser). */
export const START_CURRENCY = 120;

const RARITY_WEIGHTS: [Rarity, number][] = [
  ["common", 55],
  ["uncommon", 28],
  ["rare", 12],
  ["epic", 4],
  ["legendary", 1],
];
const RARITY_BONUS: Record<Rarity, number> = { common: 0, uncommon: 2, rare: 4, epic: 7, legendary: 11 };

export function rollRarity(rand = Math.random): Rarity {
  let r = rand() * 100;
  for (const [rarity, w] of RARITY_WEIGHTS) {
    if ((r -= w) < 0) return rarity;
  }
  return "common";
}

let uidSeq = 1;
export function newUid(): string {
  return `it${uidSeq++}`;
}

/** Équipement : statistiques de base fixes + bonus aléatoire selon la rareté, additionnés. */
export function makeEquipment(def: EquipmentDef, rarity: Rarity, rand = Math.random): ItemInstance {
  const stats: Partial<Record<StatKey, number>> = { ...def.base };
  const keys = Object.keys(def.base) as StatKey[];
  for (let i = 0; i < RARITY_BONUS[rarity]; i++) {
    const k = keys[Math.floor(rand() * keys.length)]!;
    stats[k] = (stats[k] ?? 0) + (k === "maxHp" ? 5 : 1);
  }
  return { uid: newUid(), def: def.def, name: def.name, kind: "equipment", rarity, quantity: 1, slot: def.slot, stats };
}

export function makeStack(def: string, name: string, kind: ItemInstance["kind"], rarity: Rarity, quantity: number): ItemInstance {
  const item: ItemInstance = { uid: newUid(), def, name, kind, rarity, quantity };
  if (def === POTION.def) item.description = POTION.description;
  return item;
}
