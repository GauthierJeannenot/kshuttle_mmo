/** Textes affichés pour l'élément, la race, la taille et le comportement d'un monstre (contrat 2.8). */
import type { Element, MonsterTypeInfo, Race, Size } from "../../../shared/protocol";

export const ELEMENT_NAMES: Record<Element, string> = {
  neutral: "Neutre",
  water: "Eau",
  earth: "Terre",
  fire: "Feu",
  wind: "Vent",
  poison: "Poison",
  holy: "Sacré",
  dark: "Ombre",
  ghost: "Spectre",
  undead: "Mort-vivant",
};

export const RACE_NAMES: Record<Race, string> = {
  formless: "Informe",
  undead: "Mort-vivant",
  brute: "Bête",
  plant: "Plante",
  insect: "Insecte",
  fish: "Poisson",
  demon: "Démon",
  demihuman: "Humanoïde",
  angel: "Ange",
  dragon: "Dragon",
};

export const SIZE_NAMES: Record<Size, string> = { small: "Petit", medium: "Moyen", large: "Grand" };

/** « Eau 2 · Plante · Petit · agressif, immobile ». */
export function monsterTraitsText(t: MonsterTypeInfo): string {
  const behaviour = [t.aggressive ? "agressif" : "passif", t.assist ? "solidaire" : "", t.immobile ? "immobile" : "", t.boss ? "boss" : ""]
    .filter(Boolean)
    .join(", ");
  return `${ELEMENT_NAMES[t.element]} ${t.elementLevel} · ${RACE_NAMES[t.race]} · ${SIZE_NAMES[t.size]} · ${behaviour}`;
}
