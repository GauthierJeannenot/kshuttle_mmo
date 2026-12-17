/**
 * Modèles animés des personnages, par classe de départ : une évolution reprend le modèle de sa
 * classe (`baseClassOf`). Une classe sans modèle garde la forme simple.
 *
 * Chaque fichier GLB porte un squelette et les clips `Idle`, `Walk`, `Attack`, `Hit`, `Death`,
 * et éventuellement `Sit` (sans lui, un personnage assis reste au repos).
 * Chevalier : généré par Gauthier avec Tripo (maillage, squelette Mixamo, marche et coup d'épée) ;
 * clips recadrés et complétés (repos, coup reçu, mort) sous Blender, déplacement racine retiré
 * (script dans les fichiers du projet : modeles/chevalier/rig2.py).
 * Chasseresse : modélisée et animée par script sous Blender (modeles/archer/build.py), d'après une
 * feuille de pose originale ; porte en plus un clip `Sit` (s'asseoir, figé à la fin), joué quand le joueur est assis.
 */
import { baseClassOf, type BaseClass, type Job } from "../../../shared/protocol";

export interface CharacterModelFile {
  /** Chemin relatif à `MODELS_BASE_URL`. */
  file: string;
  /** Hauteur visée, en tuiles. */
  height: number;
  /** Rotation propre au fichier (radians) pour qu'à 0 le modèle regarde vers +x monde. */
  turn: number;
  /** Vitesse au sol (tuiles/s) pour laquelle le clip de marche est joué à vitesse normale. */
  walkSpeed: number;
}

export const CHARACTER_MANIFEST: Partial<Record<BaseClass, CharacterModelFile>> = {
  // Chevalier à cape rouge : gardien, Rempart et Fils du tonnerre. Le fichier regarde vers +z.
  guardian: { file: "characters/knight.glb", height: 1.05, turn: Math.PI / 2, walkSpeed: 0.65 },
  // Chasseresse rousse à l'arc : archer, Chasseur d'Ullr et Skald. Le fichier regarde vers +z.
  archer: { file: "characters/archer.glb", height: 1.0, turn: Math.PI / 2, walkSpeed: 0.65 },
};

/** Modèle d'un joueur selon sa classe active, ou null (forme simple). */
export function characterModelFor(job: Job | undefined): CharacterModelFile | null {
  if (!job) return null;
  return CHARACTER_MANIFEST[baseClassOf(job)] ?? null;
}

/** Noms des clips attendus dans chaque fichier. */
export const CLIPS = { idle: "Idle", walk: "Walk", attack: "Attack", hit: "Hit", death: "Death", sit: "Sit" } as const;
