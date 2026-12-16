/**
 * Fichiers réels de chaque famille de modèles de décor, servis depuis `public/models/`.
 *
 * Style retenu : KayKit de Kay Lousberg (www.kaylousberg.com), licence CC0 :
 * Forest Nature Pack 1.0 et Medieval Hexagon Pack 1.0, versions gratuites (voir les
 * `License.txt` à côté des fichiers). Une famille sans fichier garde la forme simple d'origine.
 */
import type { DecorModel } from "./decor";

export interface DecorModelFiles {
  files: string[];
  /** Largeur au sol visée, en tuiles. */
  size: number;
  /** Hauteur maximale, en tuiles : les modèles élancés sont réduits pour ne pas masquer la scène. */
  maxHeight: number;
  /** Rotation propre au fichier (radians) pour qu'à 0 le modèle coure d'est en ouest. */
  turn?: number;
}

export const MODELS_BASE_URL = `${import.meta.env.BASE_URL}models/`;

const forest = (...names: string[]) => names.map((n) => `kaykit/forest/${n}_Color1.gltf`);

export const DECOR_MANIFEST: Record<DecorModel, DecorModelFiles> = {
  tree: { files: forest("Tree_1_A", "Tree_1_B", "Tree_2_A", "Tree_2_B", "Tree_3_A", "Tree_3_B"), size: 1.4, maxHeight: 2.2 },
  pine: { files: forest("Tree_4_A", "Tree_4_B"), size: 1.1, maxHeight: 2.4 },
  deadTree: { files: forest("Tree_Bare_1_A", "Tree_Bare_1_B", "Tree_Bare_2_A", "Tree_Bare_2_B"), size: 0.9, maxHeight: 2 },
  rock: { files: forest("Rock_1_G", "Rock_1_H", "Rock_1_I", "Rock_3_G", "Rock_3_H", "Rock_3_J"), size: 1.05, maxHeight: 1.3 },
  boulder: { files: forest("Rock_1_J", "Rock_1_K", "Rock_1_L", "Rock_3_M", "Rock_3_N", "Rock_3_O"), size: 1.15, maxHeight: 1.4 },
  pebble: { files: forest("Rock_2_B", "Rock_1_A", "Rock_1_B"), size: 0.3, maxHeight: 0.3 },
  bush: { files: forest("Bush_2_A", "Bush_2_B", "Bush_2_C", "Bush_4_B", "Bush_4_C"), size: 0.55, maxHeight: 0.6 },
  grass: { files: forest("Grass_1_A", "Grass_1_B", "Grass_1_C", "Grass_1_D", "Grass_2_A", "Grass_2_B", "Grass_2_C", "Grass_2_D"), size: 0.35, maxHeight: 0.4 },
  wall: { files: ["kaykit/medieval/wall_straight.gltf"], size: 1.02, maxHeight: 1.2 },
  fence: { files: ["kaykit/medieval/fence_wood_straight.gltf"], size: 1.02, maxHeight: 0.8, turn: Math.PI / 2 },
};
