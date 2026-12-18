/**
 * Modèles animés des personnages, par classe de départ : une évolution reprend le modèle de sa
 * classe (`baseClassOf`). Une classe sans modèle garde la forme simple.
 *
 * Chaque fichier GLB porte un squelette et les clips `Idle`, `Walk`, `Attack`, `Hit`, `Death`,
 * et éventuellement `Sit` (sans lui, un personnage assis reste au repos).
 * Modèles générés par Gauthier avec Tripo (maillage, squelette Mixamo, premières animations) ;
 * clips recadrés et complétés sous Blender, déplacement racine retiré (scripts dans les fichiers
 * du projet : modeles/chevalier/rig2.py, modeles/archer/rig_archer.py,
 * modeles/pretre/rig_pretre.py, modeles/mage/rig_mage.py).
 * Marchand V2 de Gauthier (déjà rigué, clips Walk, Attack et Sit) : clips renommés, Idle, Hit et
 * Death ajoutés par modeles/marchand/rig_marchand_v2.py.
 */
import { baseClassOf, type BaseClass, type EntityState, type HomunSpecies, type Job } from "../../../shared/protocol";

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
  // Archère blonde de Gauthier : archer, Chasseur d'Ullr et Skald. Le fichier regarde vers +z.
  archer: { file: "characters/archer.glb", height: 1.0, turn: Math.PI / 2, walkSpeed: 0.78 },
  // Prêtre en manteau de Gauthier, masse ajoutée : soutien, Völva et Valkyrie. Le fichier regarde vers +z.
  support: { file: "characters/priest.glb", height: 1.0, turn: Math.PI / 2, walkSpeed: 0.76 },
  // Mage blond à grande cape de Gauthier, bâton ajouté : mage, Runiste et Vitki. Le fichier regarde vers +z.
  mage: { file: "characters/mage.glb", height: 1.0, turn: Math.PI / 2, walkSpeed: 0.66 },
  // Marchand V2 de Gauthier, hache sortie seulement pour frapper : marchand, Forgeron et Alchimiste.
  // Le fichier regarde vers +z.
  merchant: { file: "characters/merchant.glb", height: 1.0, turn: Math.PI / 2, walkSpeed: 0.34 },
};

/** Modèle d'un joueur selon sa classe active, ou null (forme simple). */
export function characterModelFor(job: Job | undefined): CharacterModelFile | null {
  if (!job) return null;
  return CHARACTER_MANIFEST[baseClassOf(job)] ?? null;
}

/**
 * Homoncules de l'Alchimiste (contrat 2.21) : un modèle par espèce et par forme (`evolved`), mêmes clips.
 * Vide tant que les modèles ne sont pas livrés : l'homoncule garde la forme simple.
 */
export const HOMUN_MANIFEST: Partial<Record<`${HomunSpecies}${"" | "_evolved"}`, CharacterModelFile>> = {};

/** Modèle d'une entité : classe pour un joueur, espèce et forme pour un homoncule, sinon null. */
export function entityModelFor(e: Pick<EntityState, "kind" | "job" | "homun">): CharacterModelFile | null {
  if (e.kind === "player") return characterModelFor(e.job);
  if (e.homun) return HOMUN_MANIFEST[`${e.homun.species}${e.homun.evolved ? "_evolved" : ""}`] ?? null;
  return null;
}

/** Noms des clips attendus dans chaque fichier. */
export const CLIPS = { idle: "Idle", walk: "Walk", attack: "Attack", hit: "Hit", death: "Death", sit: "Sit" } as const;
