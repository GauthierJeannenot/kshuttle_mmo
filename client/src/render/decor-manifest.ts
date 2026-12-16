/**
 * Fichiers réels de chaque famille de modèles de décor, servis depuis `public/models/`.
 *
 * Style retenu : KayKit (Kay Lousberg, licence CC0). Une famille sans fichier garde la forme
 * simple d'origine (cube d'obstacle). `size` est la largeur au sol visée, en tuiles.
 */
import type { DecorModel } from "./decor";

export interface DecorModelFiles {
  files: string[];
  size: number;
}

export const MODELS_BASE_URL = `${import.meta.env.BASE_URL}models/`;

export const DECOR_MANIFEST: Record<DecorModel, DecorModelFiles> = {
  tree: { files: [], size: 1.3 },
  pine: { files: [], size: 1.1 },
  deadTree: { files: [], size: 1.1 },
  rock: { files: [], size: 0.95 },
  boulder: { files: [], size: 1.1 },
  bush: { files: [], size: 0.7 },
  grass: { files: [], size: 0.4 },
  flower: { files: [], size: 0.35 },
  wall: { files: [], size: 1 },
};
