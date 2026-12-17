/**
 * Quêtes journalières par niveau du joueur quand elles sont données : types de monstres et victoires
 * demandées, pour environ `DAILY_QUESTS.minutes` d'auto-combat seul par quête (rôle le plus lent, équipement
 * d'un vrai joueur : arme de départ seule avant le niveau 10). Un monstre que l'un des rôles ne tue pas assez seul
 * est écarté au profit du suivant par proximité de niveau ; s'il en reste moins que `DAILY_QUESTS.perDay`, il y a
 * moins de quêtes ce jour-là.
 * Fichier généré par `npm run quest-calibrate` (scripts/quest-calibrate.ts) : ne pas modifier à la main.
 */

import type { MonsterTypeId } from "../../../shared/protocol.ts";

export const QUEST_TABLE: Record<number, ReadonlyArray<readonly [MonsterTypeId, number]>> = {
  1: [["moss_wight", 99]],
  2: [["moss_wight", 76]],
  3: [["moss_wight", 90]],
  4: [["moss_wight", 131]],
  5: [["moss_wight", 61]],
  6: [["moss_wight", 89]],
  7: [["moss_wight", 83]],
  8: [["moss_wight", 102]],
  9: [["moss_wight", 87]],
  10: [["moss_wight", 142], ["rime_boar", 14], ["iron_wolf", 12]],
  11: [["moss_wight", 150], ["rime_boar", 15], ["iron_wolf", 16]],
  12: [["moss_wight", 147], ["rime_boar", 10], ["iron_wolf", 16]],
  13: [["moss_wight", 152], ["rime_boar", 12], ["iron_wolf", 18]],
  14: [["moss_wight", 156], ["iron_wolf", 14]],
  15: [["moss_wight", 157], ["rime_boar", 11], ["iron_wolf", 34]],
  16: [["moss_wight", 154], ["rime_boar", 12]],
  17: [["moss_wight", 158], ["rime_boar", 12]],
  18: [["moss_wight", 165], ["rime_boar", 11]],
  19: [["moss_wight", 160], ["rime_boar", 19], ["iron_wolf", 22]],
  20: [["iron_wolf", 16], ["myrljos", 16], ["cairn_haugbui", 17]],
  21: [["iron_wolf", 16], ["myrljos", 19], ["cairn_haugbui", 18]],
  22: [["iron_wolf", 20], ["myrljos", 17], ["cairn_haugbui", 19]],
  23: [["iron_wolf", 29], ["myrljos", 17], ["cairn_haugbui", 20]],
  24: [["iron_wolf", 35], ["myrljos", 18], ["cairn_haugbui", 21]],
  25: [["iron_wolf", 16], ["myrljos", 18], ["cairn_haugbui", 21]],
  26: [["iron_wolf", 13], ["myrljos", 18], ["cairn_haugbui", 21]],
  27: [["iron_wolf", 10], ["myrljos", 17], ["cairn_haugbui", 21]],
  28: [["myrljos", 18], ["cairn_haugbui", 20], ["hrimkind", 23]],
  29: [["iron_wolf", 71], ["myrljos", 20], ["cairn_haugbui", 21]],
  30: [["iron_wolf", 62], ["myrljos", 19], ["cairn_haugbui", 21]],
};
