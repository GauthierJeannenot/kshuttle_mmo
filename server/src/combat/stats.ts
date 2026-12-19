/**
 * Stats de Ragnarok pre-renewal : attributs, stats dérivées, PV max, ASPD.
 *
 * Formules reprises des mécaniques de Ragnarok Online pre-renewal (référence : émulateur rAthena,
 * gardé hors du dépôt), réécrites ici. Pur : aucune dépendance à la simulation.
 *
 * Ordre du calcul : attributs de base + bonus (équipement, renforts) → modificateurs d'attributs
 * (effets d'état à venir) → stats dérivées → bonus de dérivées → modificateurs de dérivées.
 */

import {
  ATTRIBUTE_MAX,
  ATTRIBUTE_MIN,
  ATTRIBUTES,
  attributeCost,
  attributePointsAt,
  MAX_JOB_LEVEL,
  type Attribute,
  type Job,
  type DerivedStat,
  type DerivedStats,
  type StatKey,
  type WeaponType,
} from "../../../shared/protocol.ts";

export type Attributes = Record<Attribute, number>;
export type StatBonus = Partial<Record<StatKey, number>>;

/** Type de l'arme portée (contrat 2.9), ou `fist` = sans arme. */
export type WeaponClass = "fist" | WeaponType;

/**
 * L'arme portée convient-elle à cette liste de types ? Sans liste : oui. Les gantelets valent aussi pour les
 * mains nues (Ragnarok : Iron Fists et les compétences du Moine marchent à mains nues ou aux gantelets).
 */
export function weaponFits(ws: readonly WeaponType[] | undefined, weapon: WeaponType | undefined): boolean {
  if (!ws) return true;
  if (!weapon) return ws.includes("knuckle");
  return ws.includes(weapon);
}

/**
 * Métier de Ragnarok de chaque classe (contrat 2.11) : PV (`hpFactor`, `hpIncrease` comme dans la base de métiers),
 * délai d'attaque de base par type d'arme (en dixièmes de ms × 10, « amotion »), bonus d'attributs par niveau de
 * métier (`bonus` : `[niveau de métier de Ragnarok, attribut]`, un point chacun).
 * Classes de départ = 1res classes de Ragnarok (Épéiste, Archer, Mage, Acolyte, Voleur, Marchand) ; évolutions =
 * Croisé, Chevalier, Chasseur, Barde, Sorcier, Sage, Prêtre, Moine (Valkyrie), Assassin, Malandrin, Forgeron,
 * Alchimiste. Délais de rAthena (`job_aspd.yml` pre-renewal), sauf le Forgeron, freiné (× 900/650, PR 40).
 */
export interface JobStats {
  hpFactor: number;
  hpIncrease: number;
  aspdBase: Partial<Record<WeaponClass, number>> & { fist: number };
  bonus: ReadonlyArray<readonly [number, Attribute]>;
}

export const JOB_STATS: Record<Job, JobStats> = {
  guardian: { hpFactor: 70, hpIncrease: 500, aspdBase: { fist: 400, dagger: 500, sword_1h: 550, sword_2h: 600, spear_1h: 650, spear_2h: 700, axe_1h: 700, axe_2h: 750, mace: 650 }, bonus: [[2, "str"], [6, "vit"], [10, "dex"], [14, "str"], [18, "vit"], [22, "dex"], [26, "luk"], [30, "agi"], [33, "str"], [36, "dex"], [38, "vit"], [40, "str"], [42, "vit"], [44, "luk"], [46, "agi"], [47, "str"], [49, "str"], [50, "str"]] }, // Swordman
  archer: { hpFactor: 50, hpIncrease: 500, aspdBase: { fist: 400, dagger: 600, bow: 700 }, bonus: [[2, "dex"], [6, "str"], [10, "int"], [14, "dex"], [18, "dex"], [22, "luk"], [26, "agi"], [30, "dex"], [33, "agi"], [36, "dex"], [38, "str"], [40, "str"], [42, "dex"], [44, "luk"], [46, "vit"], [47, "int"], [49, "agi"], [50, "dex"]] }, // Archer
  mage: { hpFactor: 30, hpIncrease: 500, aspdBase: { fist: 500, staff: 700, dagger: 600 }, bonus: [[2, "int"], [6, "dex"], [10, "dex"], [14, "int"], [18, "agi"], [22, "int"], [26, "agi"], [30, "luk"], [33, "int"], [36, "dex"], [38, "int"], [40, "agi"], [42, "luk"], [44, "int"], [46, "int"], [47, "agi"], [49, "luk"], [50, "int"]] }, // Mage
  support: { hpFactor: 40, hpIncrease: 500, aspdBase: { fist: 400, mace: 600, staff: 600 }, bonus: [[2, "luk"], [6, "vit"], [10, "int"], [14, "dex"], [18, "luk"], [22, "agi"], [26, "str"], [30, "vit"], [33, "int"], [36, "dex"], [38, "luk"], [40, "agi"], [42, "str"], [44, "vit"], [46, "int"], [47, "dex"], [49, "str"], [50, "luk"]] }, // Acolyte
  thief: { hpFactor: 50, hpIncrease: 500, aspdBase: { fist: 400, dagger: 500, sword_1h: 650, axe_1h: 800, bow: 800 }, bonus: [[2, "agi"], [6, "str"], [10, "dex"], [14, "vit"], [18, "int"], [22, "dex"], [26, "luk"], [30, "str"], [33, "agi"], [36, "agi"], [38, "str"], [40, "luk"], [42, "dex"], [44, "vit"], [46, "luk"], [47, "str"], [49, "dex"], [50, "agi"]] }, // Thief
  merchant: { hpFactor: 40, hpIncrease: 500, aspdBase: { fist: 400, dagger: 600, sword_1h: 700, axe_1h: 700, axe_2h: 750, mace: 700 }, bonus: [[2, "vit"], [6, "dex"], [10, "str"], [14, "dex"], [18, "vit"], [22, "str"], [26, "int"], [30, "vit"], [33, "agi"], [36, "luk"], [38, "dex"], [40, "str"], [42, "dex"], [44, "str"], [46, "luk"], [47, "vit"], [49, "str"], [50, "dex"]] }, // Merchant
  bulwark: { hpFactor: 110, hpIncrease: 700, aspdBase: { fist: 400, dagger: 500, sword_1h: 500, sword_2h: 550, spear_1h: 600, spear_2h: 600, axe_1h: 700, axe_2h: 700, mace: 650 }, bonus: [[1, "luk"], [2, "luk"], [3, "luk"], [4, "luk"], [5, "luk"], [7, "str"], [9, "int"], [11, "str"], [12, "vit"], [14, "dex"], [15, "vit"], [17, "str"], [20, "int"], [21, "int"], [22, "vit"], [23, "str"], [25, "str"], [28, "dex"], [30, "agi"], [32, "str"], [34, "dex"], [35, "int"], [36, "agi"], [38, "int"], [40, "vit"], [41, "vit"], [44, "int"], [46, "vit"], [48, "str"], [50, "vit"]] }, // Crusader
  thunder: { hpFactor: 150, hpIncrease: 500, aspdBase: { fist: 400, dagger: 500, sword_1h: 500, sword_2h: 550, spear_1h: 600, spear_2h: 600, axe_1h: 700, axe_2h: 700, mace: 650 }, bonus: [[1, "vit"], [3, "vit"], [4, "str"], [5, "luk"], [8, "vit"], [10, "str"], [11, "dex"], [12, "vit"], [13, "agi"], [15, "str"], [17, "vit"], [18, "vit"], [19, "dex"], [20, "luk"], [21, "str"], [23, "vit"], [27, "str"], [28, "luk"], [29, "vit"], [31, "dex"], [33, "str"], [36, "vit"], [37, "luk"], [38, "agi"], [40, "dex"], [43, "vit"], [46, "str"], [47, "str"], [48, "dex"], [49, "dex"]] }, // Knight
  hunter: { hpFactor: 85, hpIncrease: 500, aspdBase: { fist: 400, dagger: 600, bow: 600 }, bonus: [[1, "dex"], [3, "int"], [4, "dex"], [5, "luk"], [6, "str"], [8, "dex"], [10, "str"], [11, "str"], [12, "agi"], [14, "dex"], [15, "luk"], [17, "vit"], [19, "agi"], [20, "agi"], [21, "dex"], [23, "vit"], [27, "dex"], [29, "luk"], [31, "agi"], [33, "dex"], [34, "int"], [38, "dex"], [39, "agi"], [41, "int"], [42, "luk"], [43, "dex"], [44, "str"], [46, "int"], [47, "agi"], [49, "dex"]] }, // Hunter
  skald: { hpFactor: 75, hpIncrease: 300, aspdBase: { fist: 400, dagger: 550, bow: 650, instrument: 575 }, bonus: [[1, "dex"], [2, "agi"], [3, "str"], [5, "int"], [6, "luk"], [7, "dex"], [9, "luk"], [10, "agi"], [11, "agi"], [13, "int"], [15, "dex"], [16, "dex"], [17, "vit"], [19, "dex"], [20, "luk"], [21, "int"], [24, "agi"], [28, "str"], [30, "agi"], [32, "dex"], [33, "vit"], [35, "agi"], [38, "dex"], [40, "int"], [41, "luk"], [43, "vit"], [46, "dex"], [47, "int"], [48, "agi"], [50, "dex"]] }, // Bard
  runecaster: { hpFactor: 55, hpIncrease: 500, aspdBase: { fist: 500, staff: 625, dagger: 575 }, bonus: [[1, "int"], [2, "dex"], [4, "int"], [5, "dex"], [6, "agi"], [9, "int"], [10, "agi"], [12, "str"], [13, "dex"], [15, "luk"], [18, "int"], [22, "int"], [24, "agi"], [26, "dex"], [29, "int"], [31, "int"], [32, "dex"], [33, "int"], [34, "agi"], [36, "luk"], [38, "vit"], [39, "dex"], [40, "int"], [41, "agi"], [43, "agi"], [45, "int"], [46, "agi"], [47, "agi"], [48, "int"], [50, "int"]] }, // Wizard
  vitki: { hpFactor: 75, hpIncrease: 500, aspdBase: { fist: 450, dagger: 525, staff: 625, book: 550 }, bonus: [[1, "int"], [3, "agi"], [4, "vit"], [6, "agi"], [8, "int"], [11, "vit"], [13, "agi"], [15, "int"], [17, "luk"], [18, "vit"], [20, "dex"], [22, "agi"], [24, "int"], [25, "dex"], [27, "dex"], [30, "int"], [32, "dex"], [33, "agi"], [35, "luk"], [37, "int"], [38, "int"], [39, "dex"], [40, "luk"], [42, "str"], [44, "str"], [45, "int"], [46, "str"], [47, "str"], [48, "str"], [50, "int"]] }, // Sage
  volva: { hpFactor: 75, hpIncrease: 500, aspdBase: { fist: 400, staff: 600, mace: 600, book: 600 }, bonus: [[1, "luk"], [3, "luk"], [4, "str"], [6, "agi"], [7, "vit"], [8, "int"], [9, "int"], [10, "luk"], [11, "str"], [14, "vit"], [16, "dex"], [17, "str"], [20, "dex"], [21, "luk"], [22, "int"], [25, "dex"], [27, "str"], [29, "agi"], [31, "luk"], [32, "dex"], [34, "vit"], [35, "str"], [36, "vit"], [37, "agi"], [39, "luk"], [42, "int"], [43, "int"], [45, "vit"], [48, "agi"], [50, "luk"]] }, // Priest
  valkyrie: { hpFactor: 90, hpIncrease: 650, aspdBase: { fist: 400, knuckle: 475, mace: 575, staff: 575 }, bonus: [[1, "str"], [2, "str"], [4, "dex"], [5, "agi"], [7, "vit"], [10, "agi"], [12, "str"], [13, "str"], [15, "luk"], [16, "int"], [18, "agi"], [20, "vit"], [21, "agi"], [22, "dex"], [23, "agi"], [25, "vit"], [26, "str"], [27, "str"], [30, "dex"], [32, "luk"], [33, "vit"], [35, "agi"], [38, "int"], [40, "luk"], [41, "vit"], [43, "dex"], [44, "agi"], [46, "vit"], [49, "str"], [50, "str"]] }, // Monk
  shadowblade: { hpFactor: 110, hpIncrease: 500, aspdBase: { fist: 400, katar: 500, dagger: 500, sword_1h: 650, axe_1h: 800 }, bonus: [[1, "agi"], [2, "agi"], [3, "agi"], [4, "int"], [6, "vit"], [8, "vit"], [9, "dex"], [11, "str"], [14, "int"], [15, "agi"], [16, "agi"], [17, "agi"], [18, "agi"], [19, "agi"], [20, "agi"], [21, "agi"], [24, "dex"], [25, "str"], [27, "str"], [30, "dex"], [31, "dex"], [32, "str"], [38, "int"], [40, "dex"], [41, "dex"], [42, "int"], [45, "str"], [46, "dex"], [48, "str"], [50, "dex"]] }, // Assassin
  vargr: { hpFactor: 85, hpIncrease: 500, aspdBase: { fist: 400, dagger: 500, sword_1h: 550, bow: 650 }, bonus: [[1, "agi"], [2, "vit"], [3, "dex"], [5, "str"], [6, "vit"], [7, "agi"], [9, "vit"], [11, "dex"], [14, "vit"], [15, "vit"], [16, "agi"], [18, "dex"], [20, "dex"], [23, "agi"], [25, "str"], [26, "vit"], [27, "str"], [29, "agi"], [30, "str"], [33, "dex"], [34, "dex"], [36, "str"], [38, "int"], [39, "agi"], [42, "str"], [43, "int"], [45, "agi"], [47, "int"], [48, "int"], [50, "dex"]] }, // Rogue
  smith: { hpFactor: 90, hpIncrease: 500, aspdBase: { fist: 400, dagger: 830, sword_1h: 900, axe_1h: 900, axe_2h: 900, mace: 925 }, bonus: [[1, "dex"], [3, "str"], [4, "dex"], [5, "dex"], [7, "vit"], [8, "str"], [9, "dex"], [11, "luk"], [12, "dex"], [13, "vit"], [16, "str"], [19, "dex"], [20, "vit"], [21, "int"], [23, "str"], [26, "dex"], [28, "dex"], [29, "agi"], [31, "str"], [32, "vit"], [34, "int"], [36, "dex"], [37, "vit"], [38, "agi"], [39, "dex"], [40, "dex"], [44, "str"], [46, "luk"], [47, "dex"], [49, "vit"]] }, // Blacksmith
  alchemist: { hpFactor: 90, hpIncrease: 500, aspdBase: { fist: 400, dagger: 550, sword_1h: 575, axe_1h: 675, axe_2h: 700, mace: 650 }, bonus: [[1, "int"], [2, "dex"], [3, "dex"], [6, "str"], [8, "dex"], [9, "int"], [11, "agi"], [13, "dex"], [14, "agi"], [15, "str"], [17, "int"], [19, "dex"], [20, "vit"], [21, "dex"], [23, "int"], [24, "int"], [25, "dex"], [26, "str"], [28, "dex"], [29, "int"], [31, "vit"], [32, "dex"], [34, "str"], [36, "vit"], [38, "int"], [40, "agi"], [43, "str"], [45, "agi"], [49, "agi"], [50, "agi"]] }, // Alchemist
};

/**
 * Bonus d'attributs du niveau de métier : nos métiers vont de 1 à 41, ceux de Ragnarok de 1 à 50 ; le niveau
 * est ramené sur l'échelle de Ragnarok (41 → 50) pour que tous les bonus soient acquis au métier maximal.
 */
export function jobBonus(job: Job, jobLevel: number): Attributes {
  const out = zeroAttributes();
  const roLevel = Math.floor(((Math.max(1, Math.min(MAX_JOB_LEVEL, jobLevel)) - 1) * 49) / (MAX_JOB_LEVEL - 1)) + 1;
  for (const [level, attr] of JOB_STATS[job].bonus) if (level <= roLevel) out[attr]++;
  return out;
}

/** PV de base d'un métier à un niveau : `35 + niveau × hpIncrease/100 + Σ(2..niveau) arrondi(hpFactor × i / 100)`. */
export function baseHp(job: JobStats, level: number): number {
  let hp = 35 + Math.floor((level * job.hpIncrease) / 100);
  for (let i = 2; i <= level; i++) hp += Math.round((job.hpFactor * i) / 100);
  return hp;
}

export function baseAttributes(): Attributes {
  return { str: ATTRIBUTE_MIN, agi: ATTRIBUTE_MIN, vit: ATTRIBUTE_MIN, int: ATTRIBUTE_MIN, dex: ATTRIBUTE_MIN, luk: ATTRIBUTE_MIN };
}

export function zeroAttributes(): Attributes {
  return { str: 0, agi: 0, vit: 0, int: 0, dex: 0, luk: 0 };
}

/** Points dépensés pour amener un attribut de 1 à `value`. */
export function attributeSpent(value: number): number {
  let total = 0;
  for (let v = ATTRIBUTE_MIN; v < value; v++) total += attributeCost(v);
  return total;
}

/** Points non dépensés à un niveau, pour une répartition donnée. */
export function unspentPoints(level: number, attrs: Attributes): number {
  let spent = 0;
  for (const a of ATTRIBUTES) spent += attributeSpent(attrs[a]);
  return attributePointsAt(level) - spent;
}

export type RaiseResult = "ok" | "not_enough_points" | "attribute_max";

/** Monte un attribut de `amount` crans si les points le permettent (tout ou rien). */
export function raiseAttribute(attrs: Attributes, level: number, attribute: Attribute, amount: number): RaiseResult {
  if (!Number.isInteger(amount) || amount < 1) return "not_enough_points";
  const from = attrs[attribute];
  if (from + amount > ATTRIBUTE_MAX) return "attribute_max";
  let cost = 0;
  for (let v = from; v < from + amount; v++) cost += attributeCost(v);
  if (cost > unspentPoints(level, attrs)) return "not_enough_points";
  attrs[attribute] = from + amount;
  return "ok";
}

/** Valeur d'une stat dérivée lue dans un bonus (0 si absente). */
function bonusOf(bonus: StatBonus, key: DerivedStat): number {
  return bonus[key] ?? 0;
}

/**
 * Point d'accroche des lots suivants (effets d'état, âmes) : chaque modificateur peut changer les
 * attributs totaux (`attrs`) avant le calcul des dérivées, puis les dérivées (`derived`).
 */
export interface StatModifier {
  id: string;
  attributes?(attrs: Attributes): void;
  derived?(derived: DerivedStats, attrs: Attributes): void;
}

export interface PlayerStatsInput {
  job: Job;
  level: number;
  /** Attributs de base (répartition du joueur). */
  attributes: Attributes;
  /** Bonus de l'équipement et des renforts, additionnés. */
  bonus: StatBonus;
  /** Type de l'arme portée ; absent = mains nues. */
  weapon?: WeaponType;
  /** ATK de l'arme portée. */
  weaponAtk: number;
  /** Arme en main gauche (2.23, `DUAL_WIELD`) et son ATK. */
  offhand?: WeaponType;
  offhandAtk?: number;
  modifiers?: readonly StatModifier[];
}

export interface PlayerStats {
  /** Attributs totaux (base + bonus), utilisés par toutes les formules. */
  attributes: Attributes;
  attributeBonus: Attributes;
  derived: DerivedStats;
  weapon: WeaponClass;
  /** Arme en main gauche (2.23), absente sinon. */
  offhand?: WeaponType;
}

/** Délai d'attaque (« amotion » de Ragnarok, en dixièmes de ms × 10) → ASPD et délai entre deux attaques. */
export function aspdFromDelay(amotion: number): { aspd: number; attackDelayMs: number } {
  // ASPD 190 au plus = délai 100.
  const clamped = Math.max(100, Math.round(amotion));
  return { aspd: Math.floor((2000 - clamped) / 10), attackDelayMs: clamped * 2 };
}

/**
 * Bonus par palier lissé : dans Ragnarok, `floor(x / palier)²` ne bouge qu'aux multiples du palier
 * (FOR 89 → 90 : ATK +17 d'un coup). Ici la valeur monte entre deux paliers, en ligne droite de
 * k² vers (k + 1)², et vaut exactement k² à chaque multiple : on atteint le même palier, pas à pas.
 */
export function steppedSquare(x: number, step: number): number {
  const q = x / step;
  const k = Math.floor(q);
  return k * k + (q - k) * (2 * k + 1);
}

/**
 * ATK de statut (FOR + (FOR/10)² + DEX/5 + CHA/5 ; à l'arc, FOR et DEX inversés).
 * Paliers lissés : chaque point compte, l'arrondi se fait sur le total.
 */
export function statusAtk(attrs: Attributes, ranged: boolean): number {
  const main = ranged ? attrs.dex : attrs.str;
  const second = ranged ? attrs.str : attrs.dex;
  return Math.floor(main + steppedSquare(main, 10) + second / 5 + attrs.luk / 5);
}

/** Stats d'un joueur, bonus et modificateurs compris. */
export function computePlayerStats(input: PlayerStatsInput): PlayerStats {
  const job = JOB_STATS[input.job];
  const weapon: WeaponClass = input.weapon ?? "fist";
  const attributeBonus = zeroAttributes();
  const attrs = { ...input.attributes };
  for (const a of ATTRIBUTES) {
    attributeBonus[a] = input.bonus[a] ?? 0;
    attrs[a] = Math.max(0, attrs[a] + attributeBonus[a]);
  }
  for (const m of input.modifiers ?? []) m.attributes?.(attrs);

  const b = input.bonus;
  const level = input.level;
  const ranged = weapon === "bow";

  // PV max : PV de base du métier × (1 + VIT/100), puis bonus fixe et en %.
  const flatHp = Math.floor((baseHp(job, level) * (100 + attrs.vit)) / 100) + bonusOf(b, "maxHp");
  const maxHp = Math.max(1, Math.floor((flatHp * (100 + bonusOf(b, "maxHpPct"))) / 100));

  // MATK : INT + (INT/7)² ~ INT + (INT/5)², paliers lissés.
  const intMin = steppedSquare(attrs.int, 7);
  const intMax = steppedSquare(attrs.int, 5);
  const matkPct = 100 + bonusOf(b, "matkPct");
  const matkFlat = bonusOf(b, "matk");

  // ASPD : délai de base du métier pour son arme, réduit de (4 × AGI + DEX) / 1000, puis bonus.
  // Deux armes (Ragnarok) : (délai main droite + délai main gauche) × 0,7.
  const right = job.aspdBase[weapon] ?? job.aspdBase.fist;
  const base = input.offhand ? ((right + (job.aspdBase[input.offhand] ?? job.aspdBase.fist)) * 7) / 10 : right;
  let amotion = base - (base * (4 * attrs.agi + attrs.dex)) / 1000;
  amotion = (amotion * (100 - bonusOf(b, "aspdPct"))) / 100 - bonusOf(b, "aspd") * 10;
  const { aspd, attackDelayMs } = aspdFromDelay(amotion);

  const derived: DerivedStats = {
    maxHp,
    atk: Math.floor(((statusAtk(attrs, ranged) + bonusOf(b, "atk")) * (100 + bonusOf(b, "atkPct"))) / 100),
    weaponAtk: input.weapon ? Math.max(0, input.weaponAtk) : 0,
    ...(input.offhand ? { offhandAtk: Math.max(0, input.offhandAtk ?? 0) } : {}),
    matkMin: Math.floor(((attrs.int + intMin + matkFlat) * matkPct) / 100),
    matkMax: Math.floor(((attrs.int + intMax + matkFlat) * matkPct) / 100),
    def: Math.min(99, bonusOf(b, "def")),
    // Part fixe de la DEF douce d'un joueur : VIT/2 + VIT × 0,3 (la part aléatoire est tirée au coup),
    // arrondie sur le total pour que chaque point de VIT compte.
    defSoft: Math.floor(attrs.vit / 2 + (3 * attrs.vit) / 10) + bonusOf(b, "defSoft"),
    mdef: Math.min(99, bonusOf(b, "mdef")),
    mdefSoft: Math.floor(attrs.int + attrs.vit / 2) + bonusOf(b, "mdefSoft"),
    hit: level + attrs.dex + bonusOf(b, "hit"),
    flee: level + attrs.agi + bonusOf(b, "flee"),
    perfectDodge: 10 + attrs.luk + bonusOf(b, "perfectDodge"),
    // Katar : critique doublé (Ragnarok).
    crit: (10 + Math.floor((attrs.luk * 10) / 3) + bonusOf(b, "crit")) * (weapon === "katar" ? 2 : 1),
    aspd,
    attackDelayMs,
    // Incantation : 1 − DEX/150 (instantanée à 150), puis réduction en %.
    castPct: Math.max(0, Math.round((1 - attrs.dex / 150) * (100 - bonusOf(b, "castPct")))),
    delayPct: Math.min(100, bonusOf(b, "delayPct")),
    moveSpeedPct: bonusOf(b, "moveSpeedPct"),
    damageReductionPct: Math.min(100, bonusOf(b, "damageReductionPct")),
    rangedReductionPct: Math.min(100, bonusOf(b, "rangedReductionPct")),
    reflectPct: bonusOf(b, "reflectPct"),
    blockPct: Math.min(100, bonusOf(b, "blockPct")),
  };
  for (const m of input.modifiers ?? []) m.derived?.(derived, attrs);
  return { attributes: attrs, attributeBonus, derived, weapon, ...(input.offhand ? { offhand: input.offhand } : {}) };
}

/** Stats de combat d'un monstre (Ragnarok pre-renewal : DEF douce = VIT, MDEF douce = INT + VIT/2). */
export interface MonsterStats {
  level: number;
  atkMin: number;
  atkMax: number;
  def: number;
  mdef: number;
  attributes: Attributes;
  hit: number;
  flee: number;
  defSoft: number;
  mdefSoft: number;
}

export function computeMonsterStats(m: { level: number; atkMin: number; atkMax: number; def: number; mdef: number; attributes: Attributes }): MonsterStats {
  const a = m.attributes;
  return {
    level: m.level,
    atkMin: m.atkMin,
    atkMax: Math.max(m.atkMin, m.atkMax),
    def: m.def,
    mdef: m.mdef,
    attributes: a,
    hit: m.level + a.dex,
    flee: m.level + a.agi,
    defSoft: a.vit,
    mdefSoft: Math.floor(a.int + a.vit / 2),
  };
}
