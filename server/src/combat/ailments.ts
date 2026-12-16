/**
 * Effets d'état de Ragnarok pre-renewal (contrat 2.12) : chance d'application, durée, immunités, effets sur les stats.
 *
 * Formules reprises de Ragnarok Online pre-renewal (référence : émulateur rAthena, `status_get_sc_def`,
 * gardé hors du dépôt), réécrites ici. Pur : le hasard est tiré par l'appelant.
 *
 * Chance finale (en %) = `base × (1 − R/100) − R2`, avec R (résistance, plafonnée à 100) :
 * - poison, étourdissement, silence, saignement : VIT ;
 * - sommeil : INT ; gel, pétrification : MDEF dure ; malédiction : CHA ;
 * - cécité : (VIT + INT) / 2 ; confusion : (FOR + INT) / 2.
 * R2 = 0,1 × (CHA + niveau de la cible − niveau du responsable) ; malédiction : 0,1 × (CHA − niveau du
 * responsable) ; confusion : signe inversé (le niveau du responsable aide). Les âmes (`resist`) réduisent
 * ensuite la chance de leur pourcentage.
 */

import type { Element, ElementLevel, Race, StatusAilment } from "../../../shared/protocol.ts";
import type { Attributes } from "./stats.ts";

/** Cible d'un état. */
export interface AilmentTarget {
  player: boolean;
  level: number;
  attributes: Attributes;
  /** MDEF dure (%). */
  mdef: number;
  boss: boolean;
  race: Race | null;
  element: Element | null;
  /** Réduction de chance des âmes portées, en %. */
  resistPct?: number;
}

/** Responsable de l'état (joueur ou monstre). */
export interface AilmentSource {
  level: number;
  luk: number;
}

/** Étourdi, gelé, pétrifié, endormi : ni déplacement, ni attaque, ni compétence. */
export const INCAPACITATING: readonly StatusAilment[] = ["stun", "freeze", "stone", "sleep"];

/** États qui cessent au premier dégât reçu. */
export const BROKEN_BY_DAMAGE: readonly StatusAilment[] = ["freeze", "stone", "sleep"];

/** Insensible : boss à tout ; morts-vivants (race ou élément) au gel et à la pétrification ; CHA 0 à la malédiction. */
export function ailmentImmune(ailment: StatusAilment, t: AilmentTarget): boolean {
  if (t.boss) return true;
  if ((ailment === "freeze" || ailment === "stone") && (t.race === "undead" || t.element === "undead")) return true;
  if (ailment === "curse" && t.attributes.luk === 0) return true;
  return false;
}

/** Résistance principale R (plafonnée à 100). */
function mainResist(ailment: StatusAilment, t: AilmentTarget): number {
  const a = t.attributes;
  let r: number;
  switch (ailment) {
    case "sleep":
      r = a.int;
      break;
    case "freeze":
    case "stone":
      r = t.mdef;
      break;
    case "curse":
      r = a.luk;
      break;
    case "blind":
      r = (a.vit + a.int) / 2;
      break;
    case "confusion":
      r = (a.str + a.int) / 2;
      break;
    case "root":
      r = 0;
      break;
    default:
      r = a.vit;
  }
  return Math.min(100, Math.max(0, r));
}

/** Chance finale d'infliger l'état, en % (0 à 100), immunités comprises. */
export function ailmentChancePct(ailment: StatusAilment, baseChancePct: number, t: AilmentTarget, src: AilmentSource): number {
  if (ailmentImmune(ailment, t)) return 0;
  if (ailment === "root") return Math.min(100, Math.max(0, baseChancePct));
  const r = mainResist(ailment, t);
  let r2: number;
  if (ailment === "curse") r2 = (t.attributes.luk - src.level) / 10;
  else if (ailment === "confusion") r2 = (src.level - t.level - t.attributes.luk) / 10;
  else r2 = (t.attributes.luk + t.level - src.level) / 10;
  // Plafond de Ragnarok : la part fixe ne dépasse pas 100 % non plus.
  r2 = Math.min(100, r2);
  let chance = (baseChancePct * (100 - r)) / 100 - r2;
  chance = (chance * (100 - Math.min(100, t.resistPct ?? 0))) / 100;
  return Math.min(100, Math.max(0, chance));
}

/**
 * Durée finale, en ms (au moins 1 s). Réduction en % puis fixe, selon l'état :
 * - poison : joueur −0,75 % par VIT et −0,1 s par CHA ; monstre : durée de base ÷ 2, −0,67 % par VIT ;
 * - pétrification, entraves : aucune réduction ;
 * - gel : −1 % par MDEF dure, +0,01 s par CHA du responsable ;
 * - malédiction : −1 % par VIT ; autres : −1 % par point de R ; puis −0,01 s par CHA de la cible.
 */
export function ailmentDurationMs(ailment: StatusAilment, baseMs: number, t: AilmentTarget, src: AilmentSource): number {
  const a = t.attributes;
  let ms = baseMs;
  switch (ailment) {
    case "stone":
    case "root":
      return Math.max(1000, ms);
    case "poison":
      if (t.player) ms = ms * (1 - (0.75 * a.vit) / 100) - 100 * a.luk;
      else ms = (ms / 2) * (1 - (2 * a.vit) / 3 / 100);
      break;
    case "freeze":
      ms = ms * (1 - Math.min(100, t.mdef) / 100) + 10 * src.luk;
      break;
    case "curse":
      ms = ms * (1 - Math.min(100, a.vit) / 100) - 10 * a.luk;
      break;
    default:
      ms = ms * (1 - mainResist(ailment, t) / 100) - 10 * a.luk;
  }
  return Math.max(1000, Math.round(ms));
}

/** Élément de défense imposé par un état (gel : Eau 1, pétrification : Terre 1), sinon `null`. */
export function ailmentDefElement(ailments: Iterable<StatusAilment>): { element: Element; level: ElementLevel } | null {
  for (const a of ailments) {
    if (a === "freeze") return { element: "water", level: 1 };
    if (a === "stone") return { element: "earth", level: 1 };
  }
  return null;
}

/** Perte de PV d'un état à chaque intervalle (`ailmentTickMs`), avant plancher ; 0 = aucune. */
export function ailmentTickDamage(ailment: StatusAilment, maxHp: number, player: boolean, rng: () => number): number {
  switch (ailment) {
    case "poison":
      return 2 + Math.floor((maxHp * (player ? 15 : 5)) / 1000);
    case "stone":
      return Math.floor(maxHp / 100);
    case "bleeding":
      return 200 + Math.floor(rng() * 600);
    default:
      return 0;
  }
}

/** Intervalle des pertes de PV d'un état, en ms (0 = aucune perte). */
export function ailmentTickMs(ailment: StatusAilment): number {
  return ailment === "poison" ? 1000 : ailment === "stone" ? 5000 : ailment === "bleeding" ? 10_000 : 0;
}

/** Plancher des pertes de PV : poison et pétrification s'arrêtent à 25 % des PV max, le saignement à 1 PV. */
export function ailmentHpFloor(ailment: StatusAilment, maxHp: number): number {
  return ailment === "bleeding" ? 1 : Math.floor(maxHp / 4);
}
