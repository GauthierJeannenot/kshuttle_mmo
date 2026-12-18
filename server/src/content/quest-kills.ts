/**
 * Quêtes journalières par niveau du joueur quand elles sont données : types de monstres et victoires
 * demandées, pour environ `DAILY_QUESTS.minutes` d'auto-combat seul par quête (classe de départ la plus lente, équipement
 * d'un vrai joueur : arme de départ seule avant le niveau 10). Un monstre qu'une des classes ne tue pas assez seule, ou
 * sur lequel elle meurt plus d'une fois, est écarté au profit du suivant par proximité de niveau ; s'il en reste moins que `DAILY_QUESTS.perDay`, il y a
 * moins de quêtes ce jour-là.
 * Fichier généré par `npm run quest-calibrate` (scripts/quest-calibrate.ts) : ne pas modifier à la main.
 */

import type { MonsterTypeId } from "../../../shared/protocol.ts";

export const QUEST_TABLE: Record<number, ReadonlyArray<readonly [MonsterTypeId, number]>> = {
  1: [["moss_wight", 36]],
  2: [["moss_wight", 35]],
  3: [["moss_wight", 35]],
  4: [["moss_wight", 54]],
  5: [["moss_wight", 60]],
  6: [["moss_wight", 141]],
  7: [["moss_wight", 142]],
  8: [["moss_wight", 144], ["rime_boar", 15]],
  9: [["moss_wight", 144], ["rime_boar", 17]],
  10: [["moss_wight", 148], ["rime_boar", 43], ["iron_wolf", 85]],
  11: [["rime_boar", 67], ["iron_wolf", 49], ["myrljos", 24]],
  12: [["rime_boar", 51], ["iron_wolf", 67], ["myrljos", 30]],
  13: [["rime_boar", 42], ["iron_wolf", 66], ["myrljos", 36]],
  14: [["rime_boar", 72], ["iron_wolf", 30], ["myrljos", 40]],
  15: [["rime_boar", 96], ["iron_wolf", 89], ["myrljos", 41]],
  16: [["iron_wolf", 45], ["myrljos", 41], ["cairn_haugbui", 42]],
  17: [["rime_boar", 74], ["iron_wolf", 60], ["myrljos", 41]],
  18: [["iron_wolf", 61], ["myrljos", 41], ["cairn_haugbui", 60]],
  19: [["iron_wolf", 56], ["myrljos", 41], ["cairn_haugbui", 50]],
  20: [["iron_wolf", 51], ["myrljos", 51], ["cairn_haugbui", 76]],
  21: [["iron_wolf", 62], ["myrljos", 46], ["cairn_haugbui", 78]],
  22: [["iron_wolf", 57], ["myrljos", 46], ["cairn_haugbui", 90]],
  23: [["iron_wolf", 39], ["myrljos", 46], ["cairn_haugbui", 81]],
  24: [["iron_wolf", 106], ["myrljos", 32], ["cairn_haugbui", 86]],
  25: [["iron_wolf", 73], ["myrljos", 58], ["cairn_haugbui", 107]],
  26: [["iron_wolf", 80], ["myrljos", 62], ["cairn_haugbui", 106]],
  27: [["iron_wolf", 93], ["myrljos", 58], ["cairn_haugbui", 109]],
  28: [["iron_wolf", 93], ["myrljos", 58], ["cairn_haugbui", 101]],
  29: [["iron_wolf", 124], ["myrljos", 63], ["cairn_haugbui", 99]],
  30: [["iron_wolf", 124], ["myrljos", 64], ["cairn_haugbui", 107]],
};
