/**
 * Quêtes journalières par niveau du joueur quand elles sont données : types de monstres et victoires
 * demandées, pour environ `DAILY_QUESTS.minutes` d'auto-combat seul par quête (moyenne des trois rôles).
 * Un monstre que l'un des rôles ne tue pas assez seul est écarté au profit du suivant par proximité de
 * niveau ; s'il reste moins de `DAILY_QUESTS.perDay` monstres, chaque quête est allongée d'autant.
 * Fichier généré par `npm run quest-calibrate` (scripts/quest-calibrate.ts) : ne pas modifier à la main.
 */

import type { MonsterTypeId } from "../../../shared/protocol.ts";

export const QUEST_TABLE: Record<number, ReadonlyArray<readonly [MonsterTypeId, number]>> = {
  1: [["moss_wight", 208], ["rime_boar", 89]],
  2: [["moss_wight", 236], ["rime_boar", 102]],
  3: [["moss_wight", 179], ["rime_boar", 73], ["iron_wolf", 39]],
  4: [["moss_wight", 200], ["rime_boar", 85], ["iron_wolf", 45]],
  5: [["moss_wight", 224], ["rime_boar", 97], ["iron_wolf", 52]],
  6: [["moss_wight", 234], ["rime_boar", 107], ["iron_wolf", 60]],
  7: [["moss_wight", 261], ["rime_boar", 126], ["iron_wolf", 70]],
  8: [["rime_boar", 139], ["iron_wolf", 78], ["myrljos", 30]],
  9: [["rime_boar", 147], ["iron_wolf", 81], ["myrljos", 33]],
  10: [["rime_boar", 163], ["iron_wolf", 115], ["myrljos", 56]],
  11: [["iron_wolf", 117], ["myrljos", 60], ["cairn_haugbui", 25]],
  12: [["iron_wolf", 124], ["myrljos", 63], ["cairn_haugbui", 27]],
  13: [["iron_wolf", 125], ["myrljos", 66], ["cairn_haugbui", 29]],
  14: [["myrljos", 67], ["cairn_haugbui", 29], ["hrimkind", 27]],
  15: [["myrljos", 73], ["cairn_haugbui", 32], ["hrimkind", 29]],
  16: [["myrljos", 72], ["cairn_haugbui", 32], ["hrimkind", 32]],
  17: [["myrljos", 80], ["cairn_haugbui", 33], ["hrimkind", 34]],
  18: [["myrljos", 83], ["cairn_haugbui", 35], ["hrimkind", 35]],
  19: [["myrljos", 82], ["cairn_haugbui", 37], ["hrimkind", 35]],
  20: [["cairn_haugbui", 42], ["hrimkind", 49], ["fallen_dvergr", 27]],
  21: [["hrimkind", 52], ["fallen_dvergr", 28], ["cave_troll", 17]],
  22: [["hrimkind", 54], ["fallen_dvergr", 28], ["cave_troll", 18]],
  23: [["hrimkind", 52], ["fallen_dvergr", 29], ["cave_troll", 18]],
  24: [["fallen_dvergr", 29], ["cave_troll", 18], ["abyss_wyrmling", 22]],
  25: [["fallen_dvergr", 31], ["cave_troll", 19], ["abyss_wyrmling", 22]],
  26: [["fallen_dvergr", 33], ["cave_troll", 19], ["abyss_wyrmling", 21]],
  27: [["fallen_dvergr", 35], ["cave_troll", 19], ["abyss_wyrmling", 22]],
  28: [["fallen_dvergr", 32], ["cave_troll", 21], ["abyss_wyrmling", 22]],
  29: [["fallen_dvergr", 34], ["cave_troll", 20], ["abyss_wyrmling", 22]],
  30: [["fallen_dvergr", 35], ["cave_troll", 21], ["abyss_wyrmling", 24]],
};
