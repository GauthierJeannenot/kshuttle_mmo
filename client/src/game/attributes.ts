/**
 * Attributs façon Ragnarok, sans rendu : coût d'une montée de plusieurs crans, crans abordables.
 * Le serveur fait autorité ; ces calculs servent à l'affichage et au refus local.
 */
import { ATTRIBUTE_MAX, attributeCost } from "../../../shared/protocol";

/** Points pour monter un attribut de `value` à `value + amount` (Infinity si cela dépasse le maximum). */
export function raiseCost(value: number, amount: number): number {
  if (value + amount > ATTRIBUTE_MAX) return Infinity;
  let total = 0;
  for (let v = value; v < value + amount; v++) total += attributeCost(v);
  return total;
}

/** Crans abordables avec `points`, au plus `wanted` (0 si l'attribut est au maximum). */
export function affordableSteps(value: number, points: number, wanted: number): number {
  let steps = 0;
  let left = points;
  while (steps < wanted && value + steps < ATTRIBUTE_MAX && attributeCost(value + steps) <= left) {
    left -= attributeCost(value + steps);
    steps++;
  }
  return steps;
}
