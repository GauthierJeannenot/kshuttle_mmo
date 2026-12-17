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
  1: [["moss_wight", 40]],
  2: [["moss_wight", 33]],
  3: [["moss_wight", 48]],
  4: [["moss_wight", 43]],
  5: [["moss_wight", 44]],
  6: [["moss_wight", 45], ["iron_wolf", 13]],
  7: [["moss_wight", 196], ["iron_wolf", 18]],
  8: [["moss_wight", 201], ["rime_boar", 11], ["iron_wolf", 16]],
  9: [["moss_wight", 205], ["rime_boar", 14], ["iron_wolf", 21]],
  10: [["rime_boar", 66], ["iron_wolf", 80], ["myrljos", 21]],
  11: [["rime_boar", 73], ["iron_wolf", 66], ["myrljos", 23]],
  12: [["iron_wolf", 86], ["myrljos", 22], ["cairn_haugbui", 47]],
  13: [["iron_wolf", 86], ["myrljos", 24], ["cairn_haugbui", 65]],
  14: [["iron_wolf", 90], ["myrljos", 24], ["cairn_haugbui", 69]],
  15: [["iron_wolf", 98], ["myrljos", 28], ["cairn_haugbui", 71]],
  16: [["iron_wolf", 102], ["myrljos", 26], ["cairn_haugbui", 73]],
  17: [["iron_wolf", 93], ["myrljos", 29], ["cairn_haugbui", 78]],
  18: [["iron_wolf", 87], ["myrljos", 30], ["cairn_haugbui", 79]],
  19: [["iron_wolf", 95], ["myrljos", 32], ["cairn_haugbui", 79]],
  20: [["cairn_haugbui", 97], ["hrimkind", 13], ["fallen_dvergr", 10]],
  21: [["cairn_haugbui", 101], ["hrimkind", 12], ["fallen_dvergr", 16]],
  22: [["cairn_haugbui", 102], ["hrimkind", 14], ["fallen_dvergr", 16]],
  23: [["cairn_haugbui", 116], ["hrimkind", 19], ["fallen_dvergr", 17]],
  24: [["cairn_haugbui", 121], ["hrimkind", 21], ["fallen_dvergr", 20]],
  25: [["cairn_haugbui", 133], ["hrimkind", 22], ["fallen_dvergr", 21]],
  26: [["hrimkind", 21], ["fallen_dvergr", 22], ["abyss_wyrmling", 12]],
  27: [["cairn_haugbui", 116], ["hrimkind", 10], ["fallen_dvergr", 23]],
  28: [["cairn_haugbui", 134], ["hrimkind", 25], ["fallen_dvergr", 25]],
  29: [["hrimkind", 25], ["fallen_dvergr", 25], ["abyss_wyrmling", 15]],
  30: [["hrimkind", 32], ["fallen_dvergr", 27], ["abyss_wyrmling", 10]],
};
