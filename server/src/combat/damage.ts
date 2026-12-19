/**
 * Calcul des dégâts et des soins, façon Ragnarok pre-renewal. Pur : le hasard est injecté.
 *
 * - Toucher : `80 + HIT − FLEE` %, borné à 5–95 ; esquive parfaite (joueurs ciblés par une attaque
 *   normale) tirée avant. Les sorts touchent toujours.
 * - Critique (attaques normales des joueurs) : `crit − CHA de la cible × 0,2` % ; ATK d'arme maximale,
 *   ignore FLEE et DEF.
 * - Physique : `(ATK de statut + jet d'ATK d'arme × taille) × ratio`, puis `× (100 − DEF)/100 − DEF douce`.
 * - Magique : `jet de MATK × ratio`, puis `× (100 − MDEF)/100 − MDEF douce`.
 * - Modificateurs à venir (élément, race, âmes) : `multiplier` en %, appliqué avant les défenses.
 */

import { type Attributes, steppedSquare } from "./stats.ts";

export type Rng = () => number;

/** Entier uniforme dans [min, max]. */
export function roll(rng: Rng, min: number, max: number): number {
  if (max <= min) return min;
  return min + Math.floor(rng() * (max - min + 1));
}

/** Chance de toucher, en %. */
export function hitChance(hit: number, flee: number): number {
  return Math.min(95, Math.max(5, 80 + hit - flee));
}

/** FLEE d'un joueur assailli par `attackers` monstres : −10 % par monstre au-delà de 2. */
export function fleeUnderPressure(flee: number, attackers: number): number {
  if (attackers <= 2) return flee;
  return Math.max(0, Math.floor((flee * (100 - 10 * (attackers - 2))) / 100));
}

/** Défenseur, joueur ou monstre. */
export interface Defender {
  kind: "player" | "monster";
  def: number;
  /** Joueur : part fixe de la DEF douce (VIT/2 + VIT × 0,3 + bonus). Monstre : VIT. */
  defSoft: number;
  mdef: number;
  mdefSoft: number;
  flee: number;
  /** En dixièmes de % ; joueurs seulement. */
  perfectDodge: number;
  attributes: Attributes;
  /** Étourdi, gelé, pétrifié ou endormi (contrat 2.12) : touché à coup sûr, sans esquive parfaite. */
  helpless?: boolean;
  /** Endormi : chance de critique contre lui doublée (Ragnarok). */
  asleep?: boolean;
}

/**
 * DEF douce tirée au coup : joueur `fixe + aléa(0 .. VIT²/150 − VIT×0,3 − 1)`, monstre `VIT + aléa(0 .. (VIT/20)² − 1)`.
 * Le palier (VIT/20)² du monstre est lissé (voir `steppedSquare`).
 */
export function softDef(d: Defender, rng: Rng): number {
  const vit = d.attributes.vit;
  if (d.kind === "player") {
    const spread = Math.max(0, Math.floor((vit * vit) / 150) - Math.floor((3 * vit) / 10) - 1);
    return d.defSoft + roll(rng, 0, spread);
  }
  const spread = steppedSquare(vit, 20);
  return d.defSoft + (spread > 0 ? Math.floor(rng() * spread) : 0);
}

/** Attaquant physique. */
export type PhysicalAttacker =
  | {
      kind: "player";
      /** ATK de statut. */
      atk: number;
      weaponAtk: number;
      /** Niveau d'arme (1 à 4) ; 1 tant que les types d'armes n'existent pas. */
      weaponLevel: number;
      ranged: boolean;
      dex: number;
      hit: number;
      /** En dixièmes de %. */
      crit: number;
      /** ATK d'arme toujours au maximum (Frappe maîtresse). */
      maxPower?: boolean;
    }
  | { kind: "monster"; atkMin: number; atkMax: number; hit: number };

export interface AttackOptions {
  /** Ratio de la compétence, en % (100 = attaque normale). */
  ratioPct: number;
  /** Attaque normale : peut rater, être esquivée parfaitement (cible joueur) ou critique (attaquant joueur). */
  basic: boolean;
  /** Modificateur de taille sur l'ATK d'arme, en % (100 par défaut). */
  sizePct?: number;
  /** Autres modificateurs (élément, race…), en % (100 par défaut). */
  multiplierPct?: number;
  /** FLEE effective de la cible (après la pénalité de nombre), si différente de `Defender.flee`. */
  flee?: number;
  /** Compétence physique (contrat 2.11) : peut rater (HIT contre FLEE), sans critique ni esquive parfaite. */
  canMiss?: boolean;
  /** Chance de toucher en plus, en % (compétences). */
  hitBonus?: number;
  /** Critique forcé (riposte). */
  forceCrit?: boolean;
  /** Ignore la DEF dure et douce de la cible (compétences de monstre Frappe critique, Frappe perçante). */
  ignoreDef?: boolean;
}

export type AttackOutcome = { result: "miss"; perfect: boolean } | { result: "hit"; amount: number; crit: boolean };

/** Attaque physique (attaque normale ou compétence). */
export function physicalAttack(a: PhysicalAttacker, d: Defender, opts: AttackOptions, rng: Rng): AttackOutcome {
  let crit = !!opts.forceCrit;
  if (!crit && !opts.basic && opts.canMiss && !d.helpless && rng() * 100 >= hitChance(a.hit + (opts.hitBonus ?? 0), opts.flee ?? d.flee)) {
    return { result: "miss", perfect: false };
  }
  if (!crit && opts.basic) {
    if (d.kind === "player" && !d.helpless && rng() * 1000 < d.perfectDodge) return { result: "miss", perfect: true };
    if (a.kind === "player") {
      const chance = (a.crit - d.attributes.luk * 2) * (d.asleep ? 2 : 1);
      crit = rng() * 1000 < chance;
    }
    if (!crit && !d.helpless && rng() * 100 >= hitChance(a.hit, opts.flee ?? d.flee)) return { result: "miss", perfect: false };
  }

  let raw: number;
  if (a.kind === "player") {
    // Jet d'ATK d'arme : minimum = DEX × (80 + 20 × niveau d'arme) %, borné par l'ATK d'arme ; arc : DEX en %.
    const max = a.weaponAtk;
    let min = Math.min(max, Math.floor((a.dex * (80 + 20 * a.weaponLevel)) / 100));
    if (a.ranged) min = Math.min(max, Math.floor((min * max) / 100));
    const weapon = crit || a.maxPower ? max : roll(rng, min, max);
    raw = a.atk + Math.floor((weapon * (opts.sizePct ?? 100)) / 100);
  } else {
    raw = roll(rng, a.atkMin, a.atkMax);
  }
  raw = Math.floor((raw * opts.ratioPct) / 100);
  raw = Math.floor((raw * (opts.multiplierPct ?? 100)) / 100);
  if (!crit && !opts.ignoreDef) raw = Math.floor((raw * (100 - d.def)) / 100) - softDef(d, rng);
  // Élément à 0 % (ou moins) : aucun dégât, comme dans Ragnarok ; sinon au moins 1.
  if ((opts.multiplierPct ?? 100) <= 0) return { result: "hit", amount: 0, crit };
  return { result: "hit", amount: Math.max(1, raw), crit };
}

/** Dégâts magiques : jet de MATK × ratio, puis MDEF dure et douce. Au moins 1, sauf élément à 0 %. */
export function magicAttack(
  a: { matkMin: number; matkMax: number },
  d: Defender,
  opts: { ratioPct: number; multiplierPct?: number },
  rng: Rng,
): number {
  let raw = roll(rng, a.matkMin, a.matkMax);
  raw = Math.floor((raw * opts.ratioPct) / 100);
  raw = Math.floor((raw * (opts.multiplierPct ?? 100)) / 100);
  raw = Math.floor((raw * (100 - d.mdef)) / 100) - d.mdefSoft;
  if ((opts.multiplierPct ?? 100) <= 0) return 0;
  return Math.max(1, raw);
}

/**
 * Soin de Ragnarok : `(niveau + INT) / 8 × facteur`, puis bonus de soin en %.
 * Palier lissé : Ragnarok arrondit (niveau + INT) / 8 avant de multiplier ; ici on n'arrondit qu'à la fin.
 */
export function healAmount(level: number, int: number, factor: number, healPct = 0): number {
  return Math.max(0, Math.floor((((level + int) / 8) * factor * (100 + healPct)) / 100));
}

/** Régénération naturelle d'un tick : `VIT / 5 + PV max / 200`, au moins 1 (arrondi sur le total). */
export function regenAmount(vit: number, maxHp: number): number {
  return Math.max(1, Math.floor(vit / 5 + maxHp / 200));
}
