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
  1: [["moss_wight", 95]],
  2: [["moss_wight", 94]],
  3: [["moss_wight", 94], ["rime_boar", 10]],
  4: [["moss_wight", 104], ["rime_boar", 11]],
  5: [["moss_wight", 106]],
  6: [["moss_wight", 109], ["rime_boar", 15], ["iron_wolf", 12]],
  7: [["moss_wight", 112], ["iron_wolf", 14]],
  8: [["moss_wight", 111], ["rime_boar", 11], ["iron_wolf", 16]],
  9: [["moss_wight", 110], ["rime_boar", 14], ["iron_wolf", 21]],
  10: [["moss_wight", 117], ["rime_boar", 30], ["iron_wolf", 48]],
  11: [["moss_wight", 113], ["rime_boar", 38], ["iron_wolf", 54]],
  12: [["rime_boar", 41], ["iron_wolf", 55], ["cairn_haugbui", 11]],
  13: [["rime_boar", 41], ["iron_wolf", 56], ["cairn_haugbui", 10]],
  14: [["iron_wolf", 58], ["cairn_haugbui", 11], ["hrimkind", 21]],
  15: [["iron_wolf", 61], ["cairn_haugbui", 11], ["hrimkind", 23]],
  16: [["iron_wolf", 66], ["cairn_haugbui", 13], ["hrimkind", 27]],
  17: [["iron_wolf", 66], ["cairn_haugbui", 15], ["hrimkind", 21]],
  18: [["iron_wolf", 69], ["cairn_haugbui", 17], ["hrimkind", 22]],
  19: [["rime_boar", 54], ["iron_wolf", 71], ["cairn_haugbui", 16]],
  20: [["cairn_haugbui", 27], ["hrimkind", 30], ["fallen_dvergr", 10]],
  21: [["cairn_haugbui", 37], ["hrimkind", 12], ["fallen_dvergr", 10]],
  22: [["cairn_haugbui", 55], ["hrimkind", 27], ["fallen_dvergr", 13]],
  23: [["cairn_haugbui", 32], ["hrimkind", 34], ["fallen_dvergr", 13]],
  24: [["cairn_haugbui", 52], ["hrimkind", 26], ["fallen_dvergr", 14]],
  25: [["cairn_haugbui", 50], ["hrimkind", 34], ["fallen_dvergr", 15]],
  26: [["cairn_haugbui", 54], ["hrimkind", 29], ["fallen_dvergr", 15]],
  27: [["cairn_haugbui", 61], ["hrimkind", 10], ["fallen_dvergr", 16]],
  28: [["cairn_haugbui", 58], ["hrimkind", 36], ["fallen_dvergr", 16]],
  29: [["cairn_haugbui", 62], ["hrimkind", 39], ["fallen_dvergr", 18]],
  30: [["cairn_haugbui", 58], ["hrimkind", 40], ["fallen_dvergr", 19]],
};
