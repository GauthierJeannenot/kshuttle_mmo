/**
 * Modificateur d'élément de Ragnarok pre-renewal (contrat 2.8) : en % des dégâts, appliqué avant les défenses.
 */

import { ELEMENT_TABLE, type Element, type ElementLevel } from "../../../shared/protocol.ts";

/** Élément de défense d'un joueur (une armure élémentaire pourra le changer). */
export const PLAYER_DEF_ELEMENT: { element: Element; level: ElementLevel } = { element: "neutral", level: 1 };

/** Dégâts en % d'une frappe de l'élément `attack` sur un défenseur `defense` de niveau `level`. */
export function elementModifier(attack: Element, defense: Element, level: ElementLevel): number {
  return ELEMENT_TABLE[level - 1]![attack][defense];
}
