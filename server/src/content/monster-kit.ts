/**
 * Outils communs aux fiches de monstres : fiche brute de Ragnarok, comportements (IA) et compétences types.
 * Séparés de `monsters.ts` pour que plusieurs fichiers de fiches puissent s"en servir sans import circulaire.
 */

import type { Element, ElementLevel, MonsterTypeId, Race, Size, StatusAilment } from "../../../shared/protocol.ts";
import type { MonsterAi, MonsterSkill } from "./monsters.ts";

/** Fiche brute de Ragnarok (noms de champs de la base de référence) et réglages propres. */
export interface RagnarokEntry {
  id: MonsterTypeId;
  name: string;
  model: string;
  level: number;
  hp: number;
  baseExp: number;
  jobExp: number;
  attack: number;
  attack2: number;
  defense?: number;
  magicDefense?: number;
  str?: number;
  agi?: number;
  vit?: number;
  int?: number;
  dex?: number;
  luk?: number;
  /** Portées en cases. */
  attackRange: number;
  skillRange: number;
  chaseRange: number;
  size: Size;
  race: Race;
  element: Element;
  elementLevel: ElementLevel;
  walkSpeed: number;
  attackDelay: number;
  boss?: boolean;
  mvp?: boolean;
  escort?: boolean;
  escortType?: MonsterTypeId;
  mvpExp?: number;
  ai: MonsterAi;
  skills?: MonsterSkill[];
  respawnDelay: number;
  respawnSpread?: number;
}


/** Comportements de Ragnarok utilisés ici (numéros de la base de référence). */
export const AI = {
  /** 01 et 02 : passif (02 ramasse le butin, non repris). */
  passive: { aggressive: false, assist: false, immobile: false, castSensor: false, changeTarget: false },
  /** 03 : passif, entraide, change de cible. 07 : idem et ramasseur (non repris). */
  passiveAssist: { aggressive: false, assist: true, immobile: false, castSensor: false, changeTarget: true },
  /** 04 : agressif, change de cible. */
  aggressive: { aggressive: true, assist: false, immobile: false, castSensor: false, changeTarget: true },
  /** 10 : agressif, immobile. */
  aggressiveImmobile: { aggressive: true, assist: false, immobile: true, castSensor: false, changeTarget: false },
  /** 06 : passif et immobile (œufs, cocons). */
  passiveImmobile: { aggressive: false, assist: false, immobile: true, castSensor: false, changeTarget: false },
  /** 09 et 21 : agressif, change de cible, sensible aux incantations. */
  aggressiveCastSensor: { aggressive: true, assist: false, immobile: false, castSensor: true, changeTarget: true },
  /** 13 : agressif, entraide, change de cible. */
  aggressiveAssist: { aggressive: true, assist: true, immobile: false, castSensor: false, changeTarget: true },
  /** 17 : passif, sensible aux incantations. */
  passiveCastSensor: { aggressive: false, assist: false, immobile: false, castSensor: true, changeTarget: false },
} satisfies Record<string, MonsterAi>;

/** Frappe élémentaire de monstre (niveau `lv` : 100 % + 100 % par niveau au-delà du premier). */
export function elementalAttack(element: Element, lv: number, ratePermil: number, castMs = 0): MonsterSkill {
  return {
    id: `mob_${element}_attack`,
    effect: { kind: "attack", ratioPct: 100 * lv, hits: 1, element },
    states: ["attack"],
    ratePermil,
    delayMs: 5000,
    castMs,
  };
}

/**
 * Frappe qui inflige un état (poison, étourdissement, silence), chance de Ragnarok 50 % + 10 % par niveau
 * avant résistance. L'état lui-même est appliqué par le moteur d'états du contrat 2.12.
 */
export function ailmentAttack(id: string, ailment: StatusAilment, lv: number, ratePermil: number, castMs: number): MonsterSkill {
  return {
    id,
    effect: { kind: "attack", ratioPct: 100 * lv, hits: 1, ailment: { id: ailment, chancePct: 50 + 10 * lv } },
    states: ["attack"],
    ratePermil,
    delayMs: 5000,
    castMs,
  };
}

