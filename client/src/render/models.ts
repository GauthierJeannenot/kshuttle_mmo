/**
 * Chargement des modèles glTF/GLB du décor et conversion en maillages instanciés.
 *
 * Un fichier GLB peut contenir plusieurs maillages (tronc, feuillage…) : chacun devient une
 * « pièce » (géométrie, matériau, matrice locale). Pour poser N fois un modèle, on crée un
 * `InstancedMesh` par pièce, ce qui garde un appel de dessin par pièce quel que soit N.
 *
 * Tout échec (fichier absent, réseau) renvoie `null` : le rendu garde alors ses formes simples.
 * Les modèles générés plus tard (Tripo, Hunyuan3D) passent par le même chemin, en GLB.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

export interface ModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  /** Transformation de la pièce dans le repère du modèle, déjà normalisée (voir `normalize`). */
  matrix: THREE.Matrix4;
}

export interface LoadedModel {
  parts: ModelPart[];
  /** Hauteur après normalisation (largeur au sol = 1). */
  height: number;
}

/** Personnage animé : scène d'origine (à cloner pour chaque entité) et ses clips. */
export interface LoadedCharacter {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  /** Hauteur du modèle d'origine. */
  height: number;
}

export class ModelLibrary {
  private readonly loader = new GLTFLoader();

  static {
    // Les modèles d'un pack partagent une texture : la mettre en cache évite de la retélécharger.
    THREE.Cache.enabled = true;
  }
  private readonly cache = new Map<string, Promise<LoadedModel | null>>();
  private readonly characters = new Map<string, Promise<LoadedCharacter | null>>();

  constructor(private readonly baseUrl: string) {}

  /** Charge (une seule fois) le modèle `file`, relatif à `baseUrl`. */
  load(file: string): Promise<LoadedModel | null> {
    let p = this.cache.get(file);
    if (!p) {
      p = this.loader
        .loadAsync(`${this.baseUrl}${file}`)
        .then((gltf) => extractParts(gltf.scene))
        .catch((err: unknown) => {
          console.warn(`modèle ${file} indisponible, formes simples conservées`, err);
          return null;
        });
      this.cache.set(file, p);
    }
    return p;
  }

  /** Charge (une seule fois) un personnage animé ; `null` si le fichier manque. */
  loadCharacter(file: string): Promise<LoadedCharacter | null> {
    let p = this.characters.get(file);
    if (!p) {
      p = this.loader
        .loadAsync(`${this.baseUrl}${file}`)
        .then((gltf) => {
          const box = new THREE.Box3().setFromObject(gltf.scene);
          return { scene: gltf.scene, animations: gltf.animations, height: Math.max(box.max.y - box.min.y, 1e-6) };
        })
        .catch((err: unknown) => {
          console.warn(`personnage ${file} indisponible, forme simple conservée`, err);
          return null;
        });
      this.characters.set(file, p);
    }
    return p;
  }
}

/** Copie indépendante d'un personnage (squelette compris), posée au sol et à la hauteur voulue. */
export function cloneCharacter(model: LoadedCharacter, height: number, turn: number): THREE.Object3D {
  const inner = cloneSkinned(model.scene);
  inner.scale.setScalar(height / model.height);
  inner.rotation.y = turn;
  inner.traverse((o) => {
    // Le squelette bouge : la boîte d'origine ne suffit pas pour l'élagage.
    if (o instanceof THREE.Mesh) o.frustumCulled = false;
  });
  return inner;
}

/**
 * Aplatit la scène en pièces et la normalise : base posée sur y = 0, centrée en x/z,
 * et mise à l'échelle pour tenir dans une tuile (côté le plus large = 1).
 */
export function extractParts(root: THREE.Object3D): LoadedModel {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const footprint = Math.max(size.x, size.z, 1e-6);
  const scale = 1 / footprint;
  const center = box.getCenter(new THREE.Vector3());
  const normalize = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z));
  const parts: ModelPart[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      parts.push({ geometry: o.geometry, material: o.material, matrix: normalize.clone().multiply(o.matrixWorld) });
    }
  });
  return { parts, height: size.y * scale };
}

/** Pose d'une instance : position au sol (x, z), rotation verticale, échelle uniforme. */
export interface Instance {
  x: number;
  z: number;
  rotation: number;
  scale: number;
}

/**
 * Crée les maillages instanciés d'un modèle pour une liste de poses.
 * `tint` multiplie la couleur des matériaux (givre, roche sombre) ; les matériaux sont alors clonés.
 */
export function instantiate(model: LoadedModel, instances: Instance[], tint: number | null, lift = 0): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  const place = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const m = new THREE.Matrix4();
  for (const part of model.parts) {
    const material = tint === null && lift === 0 ? part.material : tinted(part.material, tint ?? 0xffffff, lift);
    const mesh = new THREE.InstancedMesh(part.geometry, material, Math.max(1, instances.length));
    mesh.count = instances.length;
    instances.forEach((inst, i) => {
      q.setFromAxisAngle(up, inst.rotation);
      place.compose(new THREE.Vector3(inst.x, 0, inst.z), q, new THREE.Vector3(inst.scale, inst.scale, inst.scale));
      mesh.setMatrixAt(i, m.multiplyMatrices(place, part.matrix));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    out.push(mesh);
  }
  return out;
}

function tinted(material: THREE.Material | THREE.Material[], tint: number, lift: number): THREE.Material | THREE.Material[] {
  if (Array.isArray(material)) return material.map((m) => tinted(m, tint, lift) as THREE.Material);
  const copy = material.clone();
  if ("color" in copy && copy.color instanceof THREE.Color) copy.color.multiply(new THREE.Color(tint));
  if ("emissive" in copy && copy.emissive instanceof THREE.Color) copy.emissive.setHex(lift);
  return copy;
}
