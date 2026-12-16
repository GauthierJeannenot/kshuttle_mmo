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
  type Attribute,
  type Build,
  type DerivedStat,
  type DerivedStats,
  type StatKey,
} from "../../../shared/protocol.ts";

export type Attributes = Record<Attribute, number>;
export type StatBonus = Partial<Record<StatKey, number>>;

/** Types d'armes de transition (le lot itémisation les remplacera). `fist` = sans arme. */
export type WeaponClass = "fist" | "sword_1h" | "mace" | "bow" | "staff";

/**
 * Métier de Ragnarok de chaque build : PV (`hpFactor`, `hpIncrease` comme dans la base de métiers),
 * délai d'attaque de base par type d'arme (en dixièmes de ms × 10, « amotion »), arme portée par défaut.
 * Rempart et Valkyrie = Croisé, Fils du tonnerre = Chevalier, Chasseur d'Ullr = Chasseur,
 * Runiste = Sorcier, Völva = Prêtre.
 */
export interface JobStats {
  hpFactor: number;
  hpIncrease: number;
  /** Arme du build tant que les types d'armes n'existent pas : celle-ci si une arme est portée. */
  weapon: WeaponClass;
  aspdBase: Partial<Record<WeaponClass, number>> & { fist: number };
}

export const JOB_STATS: Record<Build, JobStats> = {
  bulwark: { hpFactor: 110, hpIncrease: 700, weapon: "sword_1h", aspdBase: { fist: 400, sword_1h: 500, mace: 650 } },
  thunder: { hpFactor: 150, hpIncrease: 500, weapon: "mace", aspdBase: { fist: 400, sword_1h: 500, mace: 650 } },
  hunter: { hpFactor: 85, hpIncrease: 500, weapon: "bow", aspdBase: { fist: 400, bow: 600 } },
  runecaster: { hpFactor: 55, hpIncrease: 500, weapon: "staff", aspdBase: { fist: 500, staff: 625 } },
  volva: { hpFactor: 75, hpIncrease: 500, weapon: "mace", aspdBase: { fist: 400, mace: 600, staff: 600 } },
  valkyrie: { hpFactor: 110, hpIncrease: 700, weapon: "sword_1h", aspdBase: { fist: 400, sword_1h: 500, mace: 650 } },
};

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
  build: Build;
  level: number;
  /** Attributs de base (répartition du joueur). */
  attributes: Attributes;
  /** Bonus de l'équipement et des renforts, additionnés. */
  bonus: StatBonus;
  /** Une arme est portée (sinon : mains nues). */
  armed: boolean;
  /** ATK de l'arme portée. */
  weaponAtk: number;
  modifiers?: readonly StatModifier[];
}

export interface PlayerStats {
  /** Attributs totaux (base + bonus), utilisés par toutes les formules. */
  attributes: Attributes;
  attributeBonus: Attributes;
  derived: DerivedStats;
  weapon: WeaponClass;
}

/** Délai d'attaque (« amotion » de Ragnarok, en dixièmes de ms × 10) → ASPD et délai entre deux attaques. */
export function aspdFromDelay(amotion: number): { aspd: number; attackDelayMs: number } {
  // ASPD 190 au plus = délai 100.
  const clamped = Math.max(100, Math.round(amotion));
  return { aspd: Math.floor((2000 - clamped) / 10), attackDelayMs: clamped * 2 };
}

/** ATK de statut (FOR + (FOR/10)² + DEX/5 + CHA/5 ; à l'arc, FOR et DEX inversés). */
export function statusAtk(attrs: Attributes, ranged: boolean): number {
  const main = ranged ? attrs.dex : attrs.str;
  const second = ranged ? attrs.str : attrs.dex;
  const tens = Math.floor(main / 10);
  return main + tens * tens + Math.floor(second / 5) + Math.floor(attrs.luk / 5);
}

/** Stats d'un joueur, bonus et modificateurs compris. */
export function computePlayerStats(input: PlayerStatsInput): PlayerStats {
  const job = JOB_STATS[input.build];
  const weapon: WeaponClass = input.armed ? job.weapon : "fist";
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

  const intMin = Math.floor(attrs.int / 7);
  const intMax = Math.floor(attrs.int / 5);
  const matkPct = 100 + bonusOf(b, "matkPct");
  const matkFlat = bonusOf(b, "matk");

  // ASPD : délai de base du métier pour son arme, réduit de (4 × AGI + DEX) / 1000, puis bonus.
  const base = job.aspdBase[weapon] ?? job.aspdBase.fist;
  let amotion = base - (base * (4 * attrs.agi + attrs.dex)) / 1000;
  amotion = (amotion * (100 - bonusOf(b, "aspdPct"))) / 100 - bonusOf(b, "aspd") * 10;
  const { aspd, attackDelayMs } = aspdFromDelay(amotion);

  const derived: DerivedStats = {
    maxHp,
    atk: Math.floor(((statusAtk(attrs, ranged) + bonusOf(b, "atk")) * (100 + bonusOf(b, "atkPct"))) / 100),
    weaponAtk: input.armed ? Math.max(0, input.weaponAtk) : 0,
    matkMin: Math.floor(((attrs.int + intMin * intMin + matkFlat) * matkPct) / 100),
    matkMax: Math.floor(((attrs.int + intMax * intMax + matkFlat) * matkPct) / 100),
    def: Math.min(99, bonusOf(b, "def")),
    // Part fixe de la DEF douce d'un joueur : VIT/2 + VIT × 0,3 (la part aléatoire est tirée au coup).
    defSoft: Math.floor(attrs.vit / 2) + Math.floor((3 * attrs.vit) / 10) + bonusOf(b, "defSoft"),
    mdef: Math.min(99, bonusOf(b, "mdef")),
    mdefSoft: attrs.int + Math.floor(attrs.vit / 2) + bonusOf(b, "mdefSoft"),
    hit: level + attrs.dex + bonusOf(b, "hit"),
    flee: level + attrs.agi + bonusOf(b, "flee"),
    perfectDodge: 10 + attrs.luk + bonusOf(b, "perfectDodge"),
    crit: 10 + Math.floor((attrs.luk * 10) / 3) + bonusOf(b, "crit"),
    aspd,
    attackDelayMs,
    // Incantation : 1 − DEX/150 (instantanée à 150), puis réduction en %.
    castPct: Math.max(0, Math.round((1 - attrs.dex / 150) * (100 - bonusOf(b, "castPct")))),
  };
  for (const m of input.modifiers ?? []) m.derived?.(derived, attrs);
  return { attributes: attrs, attributeBonus, derived, weapon };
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
    mdefSoft: a.int + Math.floor(a.vit / 2),
  };
}
