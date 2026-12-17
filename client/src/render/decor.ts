/**
 * Décor d'une zone : choix purement visuel, côté client, des modèles posés sur la grille.
 *
 * Valeur des tuiles : 0 = sol ; tout le reste est infranchissable, avec 1 = rocher, falaise
 * ou mur, 2 = arbre, 3 = eau (valeurs 2 et 3 demandées au pilotage ; une valeur inconnue
 * est traitée comme un rocher). Chaque obstacle reçoit un modèle tiré du thème de la zone.
 * Le tirage est déterministe (hachage de la zone et de la tuile) : tous les joueurs voient
 * le même décor, et il ne change pas d'une connexion à l'autre.
 */
import type { ZoneInfo } from "../../../shared/protocol";

/** Famille logique de modèle ; les fichiers réels sont listés dans `decor-manifest.ts`. */
export type DecorModel = "tree" | "pine" | "deadTree" | "rock" | "boulder" | "pebble" | "bush" | "grass" | "wall" | "fence";

/** Nature d'une tuile d'obstacle, déduite de sa valeur. L'eau n'a pas de modèle : elle est peinte au sol. */
export type ObstacleKind = "rock" | "tree";

export const TILE_FLOOR = 0;
export const TILE_ROCK = 1;
export const TILE_TREE = 2;
export const TILE_WATER = 3;

export interface DecorTheme {
  /** Modèles possibles pour un obstacle, selon sa nature (pondération par répétition). */
  obstacles: Record<ObstacleKind, DecorModel[]>;
  /** Rochers hors du bord de la carte, s'ils diffèrent (en ville : murs des maisons). */
  innerRock?: DecorModel[];
  /** Accessoires non bloquants posés sur le sol. */
  floorProps: DecorModel[];
  /** Part des tuiles de sol qui reçoivent un accessoire (0 à 1). */
  floorDensity: number;
  /** Teinte multipliée sur tous les modèles (givre, roche sombre), `null` = couleurs d'origine. */
  tint: number | null;
  /** Lumière propre ajoutée aux modèles (éclaircit, ce qu'une teinte multipliée ne sait pas faire). */
  lift?: number;
  /** Couleurs du damier de sol. */
  floor: [number, number];
  /** Couleur de l'eau. */
  water: number;
}

export const DECOR_THEMES: Record<string, DecorTheme> = {
  // Járnviðr, le Bois de Fer : forêt dense, sous-bois fleuri.
  jarnvidr: {
    obstacles: { rock: ["rock", "boulder"], tree: ["tree", "tree", "pine", "pine"] },
    floorProps: ["grass", "grass", "grass", "bush", "pebble"],
    floorDensity: 0.12,
    tint: null,
    floor: [0x5b7a4a, 0x56744a],
    water: 0x3f7fa6,
  },
  // Hrímheiðr, la Lande de givre : arbres morts et pierres sous le givre.
  hrimheidr: {
    obstacles: { rock: ["rock", "boulder"], tree: ["deadTree", "deadTree", "pine"] },
    floorProps: ["grass", "pebble", "pebble"],
    floorDensity: 0.06,
    tint: 0xe6eefa,
    lift: 0x3a4652,
    floor: [0xc9d6df, 0xc2cfd9],
    water: 0x9cc3d8,
  },
  // Niðafjöll, les Monts sombres : roche nue.
  nidafjoll: {
    obstacles: { rock: ["boulder", "rock"], tree: ["deadTree", "pine"] },
    floorProps: ["pebble", "pebble", "grass"],
    floorDensity: 0.05,
    tint: 0x8a8590,
    floor: [0x5d5a58, 0x585553],
    water: 0x2c3e50,
  },
  // Askheimr : les « rochers » du plan sont l'enceinte (bord) et les palissades des enclos.
  town: {
    obstacles: { rock: ["wall"], tree: ["tree", "pine"] },
    innerRock: ["fence"],
    floorProps: ["grass"],
    floorDensity: 0.04,
    tint: null,
    floor: [0x7f8a5a, 0x7a8556],
    water: 0x4a8fb8,
  },
};

/** Thème par défaut pour une zone inconnue (zones de test, futures zones). */
export const DEFAULT_THEME: DecorTheme = DECOR_THEMES.jarnvidr!;

export function themeFor(zoneId: string): DecorTheme {
  return DECOR_THEMES[zoneId] ?? DEFAULT_THEME;
}

export interface DecorPlacement {
  model: DecorModel;
  /** Centre en coordonnées monde (x, y de la grille). */
  x: number;
  y: number;
  /** Rotation autour de la verticale, en radians. */
  rotation: number;
  /** Échelle uniforme autour de 1. */
  scale: number;
  /** Variante parmi les fichiers de la famille (indice à réduire modulo leur nombre). */
  variant: number;
  /** `true` pour un obstacle, `false` pour un accessoire de sol. */
  blocking: boolean;
}

/** Hachage entier stable (FNV-1a) d'une chaîne. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Nombre pseudo-aléatoire dans [0, 1[ propre à une tuile et à un usage. */
function rand(zoneId: string, x: number, y: number, salt: string): number {
  return hash(`${zoneId}:${x}:${y}:${salt}`) / 0x100000000;
}

/** Nature de la tuile (x, y) : sol, eau, ou obstacle portant un modèle. */
export function tileKind(zone: ZoneInfo, x: number, y: number): "floor" | "water" | ObstacleKind {
  const v = zone.tiles[y]?.[x] ?? TILE_ROCK;
  if (v === TILE_FLOOR) return "floor";
  if (v === TILE_WATER) return "water";
  if (v === TILE_TREE) return "tree";
  return "rock";
}

/** Les murs suivent la ligne qu'ils forment au lieu de tourner au hasard. */
function alignedModel(models: readonly DecorModel[]): boolean {
  return models.length > 0 && models.every((m) => m === "wall" || m === "fence");
}

/** 0 si le mur court d'est en ouest, π/2 s'il court du nord au sud. */
export function wallRotation(zone: ZoneInfo, x: number, y: number): number {
  const solid = (cx: number, cy: number) => tileKind(zone, cx, cy) === "rock";
  const horizontal = Number(solid(x - 1, y)) + Number(solid(x + 1, y));
  const vertical = Number(solid(x, y - 1)) + Number(solid(x, y + 1));
  return vertical > horizontal ? Math.PI / 2 : 0;
}

function pick<T>(list: readonly T[], r: number): T {
  return list[Math.min(list.length - 1, Math.floor(r * list.length))]!;
}

/** Liste complète des éléments de décor d'une zone. */
export function planDecor(zone: ZoneInfo): DecorPlacement[] {
  const theme = themeFor(zone.id);
  const out: DecorPlacement[] = [];
  for (let y = 0; y < zone.height; y++) {
    for (let x = 0; x < zone.width; x++) {
      const r = (salt: string) => rand(zone.id, x, y, salt);
      const kind = tileKind(zone, x, y);
      if (kind === "water") continue;
      if (kind !== "floor") {
        const border = x === 0 || y === 0 || x === zone.width - 1 || y === zone.height - 1;
        const models = kind === "rock" && !border && theme.innerRock ? theme.innerRock : theme.obstacles[kind];
        const aligned = alignedModel(models);
        out.push({
          model: pick(models, r("model")),
          x: x + 0.5 + (aligned ? 0 : (r("dx") - 0.5) * 0.2),
          y: y + 0.5 + (aligned ? 0 : (r("dy") - 0.5) * 0.2),
          rotation: aligned ? wallRotation(zone, x, y) : r("rot") * Math.PI * 2,
          scale: aligned ? 1 : 0.85 + r("scale") * 0.3,
          variant: hash(`${zone.id}:${x}:${y}:variant`),
          blocking: true,
        });
      } else if (theme.floorProps.length > 0 && r("prop") < theme.floorDensity) {
        out.push({
          model: pick(theme.floorProps, r("model")),
          x: x + 0.2 + r("dx") * 0.6,
          y: y + 0.2 + r("dy") * 0.6,
          rotation: r("rot") * Math.PI * 2,
          scale: 0.7 + r("scale") * 0.4,
          variant: hash(`${zone.id}:${x}:${y}:variant`),
          blocking: false,
        });
      }
    }
  }
  return out;
}
