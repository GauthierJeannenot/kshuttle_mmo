import { EVOLUTION_MIN_LEVEL, type Evolution } from "../../shared/protocol.ts";
import { evolve, type CharacterData } from "../src/character.ts";

/**
 * Évolution pour les tests de mécanique : le niveau de base minimal (`EVOLUTION_MIN_LEVEL`) est prêté le temps
 * d'évoluer, puis le niveau d'origine est rendu (les tests gardent leurs stats de bas niveau).
 */
export function evolveForTest(c: CharacterData, job: Evolution): void {
  const level = c.level;
  c.level = Math.max(level, EVOLUTION_MIN_LEVEL);
  const r = evolve(c, job);
  c.level = level;
  if (r !== "ok") throw new Error(`évolution de test refusée : ${r}`);
}
