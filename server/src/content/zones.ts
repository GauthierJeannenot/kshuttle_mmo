/**
 * Zones du jeu, décrites par un plan textuel lisible à l'œil.
 *
 * Légende commune :
 * - `#` rocher ou falaise, `T` arbre, `~` eau : obstacles ;
 * - `.` sol, `=` pont (sol) ;
 * - `P` point d'apparition des joueurs ;
 * - une lettre de `spawns` : point d'apparition d'un monstre du type associé ;
 * - un chiffre de `gates` : porte vers une autre zone (plusieurs tuiles possibles).
 *
 * Ajouter une zone = ajouter une entrée à `ZONES` (le plan doit être rectangulaire).
 */

import type { MonsterTypeId, ZoneId } from "../../../shared/protocol.ts";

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
}

/**
 * Járnviðr, le Bois de Fer (niveaux 1 à 10).
 * Lisière au nord-ouest (vættelins), clairières givrées au centre (grisgivres),
 * et, passé la rivière, le cœur du bois où rôdent les louves.
 */
const JARNVIDR: ZoneDef = {
  id: "jarnvidr",
  name: "Járnviðr, le Bois de Fer",
  levels: [1, 10],
  spawns: { w: "moss_wight", b: "rime_boar", f: "iron_wolf" },
  map: [
    "############################################",
    "#......TT..........TTT.....................#",
    "#..P.......w.........T.....w.......TT......#",
    "#.......T.......w..........................#",
    "#....w..........TT.....T.......w...........#",
    "#.........TT.................TT............#",
    "#..TT........w.........w...........T.......#",
    "#..TT.....................TT...........w...#",
    "#.......w.......T..........................#",
    "#######.......#####.....T......TTT.........#",
    "#.....#.....................TT.............#",
    "#..b..#.........b........b.................#",
    "#.....#...TT.........................b.....#",
    "#.........TT.......TT......#####...........#",
    "#...........b......TT......#...#.....T.....#",
    "#..T...............................b.......#",
    "#..T.......b...........b...................#",
    "#...........................TT.............#",
    "#~~~~~~~~~~~~~~~~~~~=~~~~~~~~~~~~~~~=~~~~~~#",
    "#~~~~~~~~~~~~~~~~~~~=~~~~~~~~~~~~~~~=~~~~~~#",
    "#.....TT.........................TT........#",
    "#.........f..........TTT...........f.......#",
    "#..TT..........f.....TTT...................#",
    "#..TT......................f.........TT....#",
    "#.........TT.......................f..TT...#",
    "#....f.....TT......f.......TT..............#",
    "#..........................TT..............#",
    "############################################",
  ],
};

export const ZONES: ZoneDef[] = [JARNVIDR];

export const DEFAULT_ZONE_ID: ZoneId = JARNVIDR.id;
