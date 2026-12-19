/**
 * Zones du jeu, décrites par un plan textuel lisible à l'œil.
 *
 * Légende commune :
 * - `#` rocher ou falaise, `T` arbre, `~` eau : obstacles ;
 * - `.` sol, `=` pont (sol) ;
 * - `P` point d'apparition des joueurs ;
 * - une lettre de `spawns` : point d'apparition d'un monstre du type associé ;
 * - un chiffre de `gates` : porte vers une autre zone (plusieurs tuiles possibles) ;
 * - une majuscule de `npcs` (sauf `P`) : PNJ immobile (sol).
 *
 * Ajouter une zone = ajouter une entrée à `ZONES` (le plan doit être rectangulaire).
 */

import type { MonsterTypeId, NpcRole, ZoneId } from "../../../shared/protocol.ts";
import { generateMap, type MapStyle, type Side } from "./world-gen.ts";

export interface ZoneDef {
  id: ZoneId;
  name: string;
  /** Niveaux conseillés. */
  levels: [number, number];
  map: string[];
  /** Lettre du plan -> type de monstre qui apparaît là. */
  spawns: Record<string, MonsterTypeId>;
  /** Chiffre du plan (1 à 9) -> porte vers une autre zone et porte d'arrivée là-bas. */
  gates?: Record<string, { to: ZoneId; arrival: string }>;
  /** Majuscule du plan -> PNJ placé là. */
  npcs?: Record<string, { name: string; role: NpcRole }>;
  /** Boss de zone façon MVP (contrat 2.13), qui apparaît en un point au hasard de la zone. */
  boss?: MonsterTypeId;
}

// ---------------------------------------------------------------------------
// Monde 1-30 calqué sur la carte de Ragnarok (choix de Gauthier, 19/12/2026)
// ---------------------------------------------------------------------------
//
// Askheimr joue Prontera ; chaque carte de chasse reprend une carte de Ragnarok précise (modèle en commentaire),
// avec ses espèces et ses effectifs divisés par 4 (demi-échelle : un champ de 400 cases = 120 tuiles de côté, un
// donjon de 200 cases = 60 tuiles). Les rares (×1, longue réapparition) sont ceux de la carte modèle. Plans générés
// (`world-gen.ts`). Étude complète : /mnt/project-files/monde/schema-monde-ro.md (dossier partagé du projet).
//
//                              [Hrímheiðr, Cimes]
//                                      |
//   [Járnviðr, Clairières]--[Járnviðr, Lisière]==ASKHEIMR==[Hrímheiðr, Tourbières]--[Hrímheiðr, Tertres]
//            |                         |             ||              |                         |
//   [Niðafjöll, Nisses]      [Járnviðr, Prés]    (Égouts 1-2)  (Grotte des tertres 1-2)  (Grottes de Rán 1-2)
//            |                         |
//   [Niðafjöll, Thurses]--[Járnviðr, Bois chantant]...[Niðafjöll, Éboulis]
//            |
//   (Mine des thurses 1-2)

interface HuntingMap {
  id: ZoneId;
  name: string;
  levels: [number, number];
  /** Carte de Ragnarok reprise (référence interne). */
  model: string;
  style: MapStyle;
  size: [number, number];
  /** Type de monstre -> nombre (effectif de Ragnarok ÷ 4). */
  population: Array<[MonsterTypeId, number]>;
  boss?: MonsterTypeId;
}

const HUNTING_MAPS: HuntingMap[] = [
  // --- Járnviðr, le Bois de Fer : champs de Prontera et de Geffen --------------
  { id: "jarnvidr", name: "Járnviðr, la Lisière", levels: [1, 5], model: "prt_fild08", style: "forest", size: [120, 120],
    population: [["moss_wight", 18], ["mani_hare", 10], ["sap_cocoon", 5], ["ember_drop", 3]] },
  { id: "jarnvidr_west", name: "Járnviðr, les Clairières", levels: [2, 6], model: "gef_fild07 (+ Eclipse de prt_fild02)", style: "forest", size: [114, 114],
    population: [["root_grub", 15], ["iron_gnat", 8], ["moss_wight", 5], ["sap_cocoon", 3], ["skoll_hare", 1]] },
  { id: "jarnvidr_south", name: "Járnviðr, les Prés", levels: [3, 10], model: "prt_fild09 + moc_fild01", style: "heath", size: [120, 120],
    population: [["rime_boar", 18], ["iron_wolf", 13], ["ash_chick", 5], ["heath_egg", 5], ["crag_vulture", 3]] },
  { id: "jarnvidr_deep", name: "Járnviðr, le Bois chantant", levels: [9, 16], model: "prt_fild07 + prt_fild04", style: "forest", size: [120, 120],
    population: [["bragi_cricket", 20], ["saga_moth", 10], ["venom_wight", 8], ["skald_cricket", 1]], boss: "eldklo" },
  { id: "sewers_1", name: "Égouts d'Askheimr, 1er niveau", levels: [4, 11], model: "prt_sewb1", style: "cave", size: [96, 96],
    population: [["crawler_egg", 20], ["crawler", 8], ["hel_bat", 3], ["foundation_rat", 3]] },
  { id: "sewers_2", name: "Égouts d'Askheimr, 2e niveau", levels: [6, 16], model: "prt_sewb2", style: "cave", size: [60, 60],
    population: [["crawler", 18], ["foundation_rat", 15], ["murk_jelly", 8], ["crawler_egg", 5], ["peat_spore", 5], ["hel_bat", 3]] },

  // --- Hrímheiðr, la Lande de givre : champs de Payon, Mjolnir, grottes ---------
  { id: "hrimheidr", name: "Hrímheiðr, les Tourbières", levels: [4, 16], model: "pay_fild08", style: "heath", size: [84, 120],
    population: [["peat_spore", 18], ["hexed_willow", 13], ["moss_wight", 8], ["sap_cocoon", 5]] },
  { id: "hrimheidr_peaks", name: "Hrímheiðr, les Cimes", levels: [16, 25], model: "mjolnir_09 + mjolnir_06", style: "mountain", size: [120, 120],
    population: [["stone_stag", 18], ["peak_beetle", 8], ["heath_wolf", 8], ["ratatoskr_kin", 5], ["pass_hedgehog", 5]], boss: "hati" },
  { id: "hrimheidr_east", name: "Hrímheiðr, la Lande des tertres", levels: [18, 25], model: "pay_fild09 + pay_fild07 (+ Vagabond Wolf de moc_fild03)", style: "heath", size: [120, 120],
    population: [["smoke_fox", 15], ["barrow_willow", 12], ["snow_bjorn", 12], ["haunted_egg", 5], ["garmr", 1]] },
  { id: "cairn_cave_1", name: "Grotte des tertres, 1er niveau", levels: [8, 15], model: "pay_dun00", style: "cave", size: [60, 60],
    population: [["bone_draugr", 9], ["cairn_haugbui", 5], ["hel_bat", 4], ["venom_wight", 4]] },
  { id: "cairn_cave_2", name: "Grotte des tertres, 2e niveau", levels: [24, 31], model: "pay_dun01", style: "cave", size: [90, 90],
    population: [["draugr_warrior", 13], ["draugr_archer", 8], ["haunted_egg", 4], ["abyss_bat", 1]] },
  { id: "ran_grotto_1", name: "Grottes de Rán, 1er niveau", levels: [10, 21], model: "iz_dun00 (+ Toad de gef_fild01)", style: "cave", size: [120, 120],
    population: [["murk_jelly", 16], ["ran_jelly", 11], ["fjord_louse", 4], ["myrljos", 4], ["fjord_crab", 4], ["ran_toad", 1]] },
  { id: "ran_grotto_2", name: "Grottes de Rán, 2e niveau", levels: [11, 23], model: "iz_dun01", style: "cave", size: [90, 90],
    population: [["fjord_crab", 15], ["fjord_louse", 13], ["myrljos", 8], ["ran_jelly", 4], ["aegir_conch", 4], ["murk_jelly", 3]] },

  // --- Niðafjöll, les Monts sombres : Orcs, Goblins, désert de Morroc ------------
  { id: "nidafjoll", name: "Niðafjöll, les Éboulis", levels: [15, 27], model: "moc_fild13 + prt_fild10 (sans Desert Wolf, choix de Gauthier pour le Skald)", style: "mountain", size: [114, 120],
    population: [["abyss_wyrmling", 15], ["cave_troll", 15], ["rock_snake", 6], ["hrimkind", 5]] },
  { id: "nidafjoll_thurs", name: "Niðafjöll, le Camp des thurses", levels: [24, 31], model: "gef_fild02 + gef_fild10", style: "mountain", size: [120, 120],
    population: [["thurs_matron", 15], ["thurs_warrior", 15], ["cave_troll", 5]], boss: "brokkr" },
  { id: "nidafjoll_nisse", name: "Niðafjöll, le Vallon des nisses", levels: [25, 28], model: "gef_fild11", style: "forest", size: [120, 120],
    population: [["nisse_raider", 28], ["nisse_archer", 5], ["venom_wight", 4], ["nisse_chief", 1]] },
  { id: "thurs_mine_1", name: "Mine des thurses, 1er niveau", levels: [17, 28], model: "orcsdun01", style: "cave", size: [60, 60],
    population: [["dead_thurs", 20], ["hel_bat", 4], ["hrimkind", 3], ["thurs_bones", 3], ["abyss_bat", 1]] },
  { id: "thurs_mine_2", name: "Mine des thurses, 2e niveau", levels: [24, 31], model: "orcsdun02 (+ Zerom de in_sphinx1)", style: "cave", size: [60, 60],
    population: [["thurs_bones", 13], ["black_thurs", 13], ["hrimkind", 5], ["abyss_bat", 5], ["fallen_dvergr", 5]] },
];

/** Passages entre cartes : [zone, côté, zone, côté]. Askheimr a ses portes dessinées (1 ouest, 2 nord, 3 est, 4 sud). */
const LINKS: Array<[ZoneId, Side, ZoneId, Side]> = [
  ["town", "west", "jarnvidr", "east"],
  ["town", "north", "hrimheidr_peaks", "south"],
  ["town", "east", "hrimheidr", "west"],
  ["town", "south", "sewers_1", "north"],
  ["sewers_1", "south", "sewers_2", "north"],
  ["jarnvidr", "west", "jarnvidr_west", "east"],
  ["jarnvidr", "south", "jarnvidr_south", "north"],
  ["jarnvidr_south", "south", "jarnvidr_deep", "north"],
  ["jarnvidr_deep", "east", "nidafjoll", "west"],
  ["jarnvidr_west", "south", "nidafjoll_nisse", "north"],
  ["nidafjoll_nisse", "south", "nidafjoll_thurs", "north"],
  ["nidafjoll_thurs", "east", "jarnvidr_deep", "west"],
  ["nidafjoll_thurs", "south", "thurs_mine_1", "north"],
  ["thurs_mine_1", "south", "thurs_mine_2", "north"],
  ["hrimheidr", "east", "hrimheidr_east", "west"],
  ["hrimheidr", "south", "cairn_cave_1", "north"],
  ["cairn_cave_1", "south", "cairn_cave_2", "north"],
  ["hrimheidr_east", "south", "ran_grotto_1", "north"],
  ["ran_grotto_1", "south", "ran_grotto_2", "north"],
  ["hrimheidr_peaks", "east", "hrimheidr_east", "north"],
];

const TOWN_GATES: Record<Side, string> = { west: "1", north: "2", east: "3", south: "4" };
/** Chiffre de porte de chaque côté de chaque carte de chasse (dans l'ordre nord, est, sud, ouest). */
const SIDE_ORDER: Side[] = ["north", "east", "south", "west"];
function gateDigit(zone: ZoneId, side: Side): string {
  if (zone === "town") return TOWN_GATES[side];
  const used = SIDE_ORDER.filter((s) => LINKS.some(([a, sa, b, sb]) => (a === zone && sa === s) || (b === zone && sb === s)));
  const i = used.indexOf(side);
  if (i < 0) throw new Error(`zone ${zone} : pas de porte au côté ${side}`);
  return String(i + 1);
}
function gatesOf(zone: ZoneId): Record<string, { to: ZoneId; arrival: string }> {
  const out: Record<string, { to: ZoneId; arrival: string }> = {};
  for (const [a, sa, b, sb] of LINKS) {
    if (a === zone) out[gateDigit(a, sa)] = { to: b, arrival: gateDigit(b, sb) };
    if (b === zone) out[gateDigit(b, sb)] = { to: a, arrival: gateDigit(a, sa) };
  }
  return out;
}
const SPAWN_LETTERS = "abcdefghijklmnopqrsuvwxyz";

function huntingZone(m: HuntingMap): ZoneDef {
  const spawns: Record<string, MonsterTypeId> = {};
  const counts: Record<string, number> = {};
  m.population.forEach(([type, count], i) => {
    const letter = SPAWN_LETTERS[i]!;
    spawns[letter] = type;
    counts[letter] = count;
  });
  const gates = gatesOf(m.id);
  const sides: Partial<Record<Side, string>> = {};
  for (const s of SIDE_ORDER) if (LINKS.some(([a, sa, b, sb]) => (a === m.id && sa === s) || (b === m.id && sb === s))) sides[s] = gateDigit(m.id, s);
  const map = generateMap({ seed: m.id, width: m.size[0], height: m.size[1], style: m.style, gates: sides, counts });
  return { id: m.id, name: m.name, levels: m.levels, spawns, gates, map, ...(m.boss ? { boss: m.boss } : {}) };
}

/**
 * Askheimr, le Foyer du frêne : la ville carrefour, zone sûre sans monstres.
 * Une porte vers chaque zone de chasse (ouest : Járnviðr, nord : Hrímheiðr, est : Niðafjöll),
 * maisons au nord et au sud, puits sacré au centre. Les nouveaux personnages y démarrent.
 */
const TOWN: ZoneDef = {
  id: "town",
  name: "Askheimr, le Foyer du frêne",
  levels: [1, 30],
  spawns: {},
  gates: gatesOf("town"),
  npcs: {
    S: { name: "Hildr, gardienne du coffre", role: "storage" },
    Q: { name: "Sigrún, la messagère", role: "quests" },
  },
  map: [
    "###############22###############",
    "#TT.....######......######...TT#",
    "#T......#....#......#....#....T#",
    "#.......#....#......#....#.....#",
    "#.......###.##......##.###.....#",
    "#..........S...................#",
    "#..TT........................TT#",
    "#..TT.....................T..TT#",
    "#.............~~~~.............#",
    "#.............~~~~.............#",
    "1.............~~~~.............3",
    "1......................P.......3",
    "#....................Q.........#",
    "#..TT..........................#",
    "#..TT....###.##......##.###....#",
    "#........#....#......#....#....#",
    "#........#....#......#....#....#",
    "#........######......######....#",
    "#T.............................#",
    "#TT..........TT....TT.........T#",
    "###############44###############",
  ],
};

export const ZONES: ZoneDef[] = [TOWN, ...HUNTING_MAPS.map(huntingZone)];

export const DEFAULT_ZONE_ID: ZoneId = TOWN.id;
