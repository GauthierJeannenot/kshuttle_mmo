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
  7: [["moss_wight", 167], ["rime_boar", 10]],
  8: [["moss_wight", 170]],
  9: [["moss_wight", 173], ["rime_boar", 17]],
  10: [["moss_wight", 169], ["rime_boar", 43], ["iron_wolf", 77]],
  11: [["rime_boar", 67], ["iron_wolf", 52], ["myrljos", 36]],
  12: [["rime_boar", 51], ["iron_wolf", 74], ["myrljos", 45]],
  13: [["moss_wight", 213], ["rime_boar", 42], ["iron_wolf", 46]],
  14: [["moss_wight", 213], ["rime_boar", 72], ["iron_wolf", 30]],
  15: [["rime_boar", 96], ["iron_wolf", 65], ["myrljos", 49]],
  16: [["rime_boar", 89], ["iron_wolf", 45], ["myrljos", 35]],
  17: [["iron_wolf", 60], ["myrljos", 46], ["cairn_haugbui", 67]],
  18: [["rime_boar", 104], ["iron_wolf", 61], ["myrljos", 34]],
  19: [["iron_wolf", 56], ["myrljos", 53], ["cairn_haugbui", 81]],
  20: [["iron_wolf", 51], ["myrljos", 60], ["cairn_haugbui", 96]],
  21: [["iron_wolf", 62], ["myrljos", 51], ["cairn_haugbui", 92]],
  22: [["iron_wolf", 57], ["myrljos", 60], ["cairn_haugbui", 111]],
  23: [["iron_wolf", 39], ["myrljos", 73], ["cairn_haugbui", 58]],
  24: [["iron_wolf", 106], ["myrljos", 65], ["cairn_haugbui", 114]],
  25: [["iron_wolf", 90], ["myrljos", 59], ["cairn_haugbui", 101]],
  26: [["iron_wolf", 125], ["myrljos", 69], ["cairn_haugbui", 110]],
  27: [["iron_wolf", 93], ["myrljos", 78], ["cairn_haugbui", 111]],
  28: [["iron_wolf", 93], ["myrljos", 78], ["cairn_haugbui", 110]],
  29: [["iron_wolf", 142], ["myrljos", 79], ["cairn_haugbui", 91]],
  30: [["iron_wolf", 179], ["myrljos", 79], ["cairn_haugbui", 111]],
};
