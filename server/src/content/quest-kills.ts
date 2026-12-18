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
  2: [["moss_wight", 37]],
  3: [["moss_wight", 48]],
  4: [["moss_wight", 68]],
  5: [["moss_wight", 65]],
  6: [["moss_wight", 152]],
  7: [["moss_wight", 167]],
  8: [["moss_wight", 170], ["rime_boar", 15]],
  9: [["moss_wight", 173], ["rime_boar", 17]],
  10: [["moss_wight", 169], ["rime_boar", 43], ["iron_wolf", 77]],
  11: [["rime_boar", 67], ["iron_wolf", 52], ["myrljos", 42]],
  12: [["rime_boar", 51], ["iron_wolf", 74], ["myrljos", 42]],
  13: [["rime_boar", 42], ["iron_wolf", 46], ["myrljos", 41]],
  14: [["moss_wight", 213], ["rime_boar", 72], ["iron_wolf", 30]],
  15: [["rime_boar", 96], ["iron_wolf", 82], ["myrljos", 44]],
  16: [["rime_boar", 89], ["iron_wolf", 45], ["myrljos", 48]],
  17: [["rime_boar", 74], ["iron_wolf", 60], ["myrljos", 49]],
  18: [["rime_boar", 104], ["iron_wolf", 61], ["myrljos", 34]],
  19: [["iron_wolf", 56], ["myrljos", 51], ["cairn_haugbui", 80]],
  20: [["iron_wolf", 51], ["myrljos", 57], ["cairn_haugbui", 76]],
  21: [["iron_wolf", 62], ["myrljos", 53], ["cairn_haugbui", 78]],
  22: [["iron_wolf", 57], ["myrljos", 55], ["cairn_haugbui", 90]],
  23: [["iron_wolf", 39], ["myrljos", 58], ["cairn_haugbui", 58]],
  24: [["iron_wolf", 106], ["myrljos", 57], ["cairn_haugbui", 86]],
  25: [["iron_wolf", 90], ["myrljos", 58], ["cairn_haugbui", 101]],
  26: [["iron_wolf", 125], ["myrljos", 66], ["cairn_haugbui", 106]],
  27: [["iron_wolf", 93], ["myrljos", 73], ["cairn_haugbui", 109]],
  28: [["iron_wolf", 93], ["myrljos", 71], ["cairn_haugbui", 97]],
  29: [["iron_wolf", 142], ["myrljos", 78], ["cairn_haugbui", 91]],
  30: [["iron_wolf", 179], ["myrljos", 74], ["cairn_haugbui", 104]],
};
