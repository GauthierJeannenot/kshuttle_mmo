/**
 * Quêtes journalières par niveau du joueur quand elles sont données : types de monstres et victoires
 * demandées, pour environ `DAILY_QUESTS.minutes` d'auto-combat seul par quête (moyenne des trois rôles).
 * Un monstre que l'un des rôles ne tue pas assez seul est écarté au profit du suivant par proximité de
 * niveau ; s'il reste moins de `DAILY_QUESTS.perDay` monstres, chaque quête est allongée d'autant.
 * Fichier généré par `npm run quest-calibrate` (scripts/quest-calibrate.ts) : ne pas modifier à la main.
 */

import type { MonsterTypeId } from "../../../shared/protocol.ts";

export const QUEST_TABLE: Record<number, ReadonlyArray<readonly [MonsterTypeId, number]>> = {
  1: [["moss_wight", 697]],
  2: [["moss_wight", 710]],
  3: [["moss_wight", 352], ["rime_boar", 36]],
  4: [["moss_wight", 356], ["rime_boar", 35]],
  5: [["moss_wight", 356], ["rime_boar", 38]],
  6: [["moss_wight", 366], ["rime_boar", 41]],
  7: [["moss_wight", 365], ["rime_boar", 38]],
  8: [["moss_wight", 367], ["rime_boar", 44]],
  9: [["moss_wight", 246], ["rime_boar", 34], ["iron_wolf", 35]],
  10: [["rime_boar", 85], ["iron_wolf", 80], ["myrljos", 34]],
  11: [["rime_boar", 80], ["iron_wolf", 54], ["myrljos", 32]],
  12: [["iron_wolf", 56], ["myrljos", 32], ["cairn_haugbui", 44]],
  13: [["iron_wolf", 61], ["myrljos", 39], ["cairn_haugbui", 44]],
  14: [["iron_wolf", 84], ["myrljos", 36], ["cairn_haugbui", 51]],
  15: [["iron_wolf", 71], ["myrljos", 38], ["cairn_haugbui", 48]],
  16: [["iron_wolf", 88], ["myrljos", 39], ["cairn_haugbui", 54]],
  17: [["iron_wolf", 90], ["myrljos", 40], ["cairn_haugbui", 55]],
  18: [["iron_wolf", 91], ["myrljos", 41], ["cairn_haugbui", 55]],
  19: [["iron_wolf", 85], ["myrljos", 43], ["cairn_haugbui", 58]],
  20: [["myrljos", 59], ["cairn_haugbui", 80], ["hrimkind", 39]],
  21: [["cairn_haugbui", 83], ["hrimkind", 38], ["fallen_dvergr", 17]],
  22: [["cairn_haugbui", 88], ["hrimkind", 49], ["fallen_dvergr", 26]],
  23: [["hrimkind", 58], ["fallen_dvergr", 30], ["abyss_wyrmling", 14]],
  24: [["cairn_haugbui", 94], ["hrimkind", 60], ["fallen_dvergr", 33]],
  25: [["cairn_haugbui", 94], ["hrimkind", 62], ["fallen_dvergr", 31]],
  26: [["cairn_haugbui", 100], ["hrimkind", 60], ["fallen_dvergr", 31]],
  27: [["hrimkind", 46], ["fallen_dvergr", 34], ["abyss_wyrmling", 14]],
  28: [["cairn_haugbui", 80], ["hrimkind", 58], ["fallen_dvergr", 32]],
  29: [["cairn_haugbui", 101], ["hrimkind", 61], ["fallen_dvergr", 37]],
  30: [["cairn_haugbui", 104], ["hrimkind", 66], ["fallen_dvergr", 39]],
};
