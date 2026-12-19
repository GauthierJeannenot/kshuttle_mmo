/**
 * Rendu three.js en vue isométrique (caméra orthographique) : décor en modèles glTF (KayKit),
 * entités en formes simples provisoires, sauf les classes qui ont un modèle animé
 * (`character-manifest.ts`) : le modèle remplace alors la forme, qui reste invisible pour le
 * clic, et un anneau au sol garde la couleur (soi, groupe, autre joueur).
 *
 * Repère : la position monde (x, y) devient (x, 0, y) dans la scène ; une tuile (i, j)
 * couvre [i, i+1] × [j, j+1]. La caméra regarde depuis (+x, +y, +z) : le haut de l'écran
 * correspond à la direction monde (-1, -1), ce que suppose `screenToWorldDir`.
 *
 * Noms, barres de PV et textes flottants sont des éléments HTML superposés.
 */
import * as THREE from "three";
import type { EntityId, EntityKind, EntityState, GroundType, Vec2, ZoneInfo } from "../../../shared/protocol";
import { FLOATER_LIFETIME_MS, type Floater } from "../game/state";
import { ailmentText, debuffText } from "../game/labels";
import type { AnimCue } from "../game/anim-cues";
import { CharacterAnimator } from "./animator";
import { entityModelFor } from "./character-manifest";
import { planDecor, themeFor, tileKind, type DecorPlacement } from "./decor";
import { DECOR_MANIFEST, MODELS_BASE_URL, type DecorModelFiles } from "./decor-manifest";
import { cloneCharacter, instantiate, ModelLibrary } from "./models";

export interface RenderView {
  entities: EntityState[];
  you: EntityId | null;
  target: EntityId | null;
  /** Monstre que l'auto-combat attaque ou rejoint (anneau discret). */
  autoTarget: EntityId | null;
  /** Monstre survolé (focus temporaire de l'auto-combat). */
  hovered: EntityId | null;
  /** Destination d'un `move_to` en cours. */
  moveTarget: Vec2 | null;
  isDead: (id: EntityId) => boolean;
  /** Nom du joueur à qui le monstre est attribué, s'il ne s'agit pas de nous. */
  taggedByOther: (e: EntityState) => string | null;
  /** Soi-même ou un coéquipier (couleur du groupe). */
  isPartyMember?: (id: EntityId) => boolean;
  floaters: Floater[];
  now: number;
  /** Boss de zone (2.13) : dessiné plus grand et d'une autre couleur. */
  isBoss?: (e: EntityState) => boolean;
  /** Tombes des boss morts (2.13). */
  tombs?: Vec2[];
  /** Faille ouverte dans la zone (2.24). */
  rift?: Vec2 | null;
  /** Dernière attaque lancée et dernier coup reçu par entité (animations). */
  cues?: (id: EntityId) => AnimCue | undefined;
}

/** Couleurs provisoires. */
const COLORS = {
  background: 0x1b2030,
  wall: 0x7d7468,
  /** Arbre sans modèle chargé. */
  tree: 0x3f5f35,
  self: 0xf0c44c,
  player: 0x5aa0e6,
  /** Coéquipier. */
  partyMember: 0x5ad0a0,
  monster: 0xd9544f,
  /** Monstre attribué à un autre joueur : terne, pour ne pas inviter à le frapper. */
  taggedOther: 0x8f7fa8,
  /** Monstre qui rentre à son point d'apparition : inattaquable. */
  evading: 0x9aa3b5,
  autoTarget: 0xff8a3d,
  npc: 0x6cc28a,
  /** Compagnon (golem, plante de l'Alchimiste, contrat 2.11). */
  companion: 0xb58a5a,
  /** Piège au sol du Chasseur (2.22). */
  trap: 0xd9a441,
  /** Zone au sol (2.25), teinte par défaut ; voir `GROUND_COLORS`. */
  ground: 0x9fd3ff,
  /** Porte vers une autre zone. */
  gate: 0x7fb7d9,
  /** Boss de zone (2.13). */
  boss: 0x9b3fd1,
  tomb: 0x8a8a8a,
  dead: 0x666666,
  target: 0xffe066,
  hover: 0xffffff,
  destination: 0xffffff,
} as const;

/** Taille de la vue, en tuiles visibles verticalement, au zoom 1. */
const VIEW_HEIGHT = 14;
const CAMERA_DISTANCE = 40;

interface EntityVisual {
  group: THREE.Group;
  body: THREE.Mesh;
  nose: THREE.Mesh;
  material: THREE.MeshLambertMaterial;
  /** Fichier du modèle animé voulu (classe active), null = forme simple. */
  modelFile: string | null;
  /** Modèle animé une fois chargé. */
  character: CharacterAnimator | null;
  /** Anneau au sol qui porte la couleur quand un modèle remplace la forme. */
  footRing: THREE.Mesh;
  kind: EntityKind;
  label: HTMLDivElement;
  hpFill: HTMLDivElement;
  nameEl: HTMLSpanElement;
  tagEl: HTMLSpanElement;
  /** Enseigne d'échoppe (2.17), au-dessus du nom ; cliquable (`data-vendor`). */
  signEl: HTMLButtonElement;
  /** Chariot du marchand (2.16), créé au premier besoin. */
  cart: THREE.Group | null;
}

/** Zones au sol (2.25) : Safety Wall bleu, Fire Wall rouge-orangé, Land Protector vert. */
const GROUND_COLORS: Record<GroundType, number> = {
  safety_wall: 0x7fc4ff,
  fire_wall: 0xff6a2b,
  land_protector: 0x7bd88f,
};

/**
 * Chariot provisoire (2.16) : caisse sur deux roues, derrière le joueur (le nez pointe vers +x local).
 * Le vrai modèle viendra de Tripo (fichiers de Gauthier).
 */
let cartParts: { box: THREE.BufferGeometry; wheel: THREE.BufferGeometry; shaft: THREE.BufferGeometry; wood: THREE.Material; dark: THREE.Material } | null = null;
function makeCart(): THREE.Group {
  cartParts ??= {
    box: new THREE.BoxGeometry(0.55, 0.28, 0.5),
    wheel: new THREE.CylinderGeometry(0.17, 0.17, 0.06, 12).rotateX(Math.PI / 2),
    shaft: new THREE.BoxGeometry(0.4, 0.04, 0.04),
    wood: new THREE.MeshLambertMaterial({ color: 0x8a5a2b }),
    dark: new THREE.MeshLambertMaterial({ color: 0x3b2a1a }),
  };
  const g = new THREE.Group();
  const box = new THREE.Mesh(cartParts.box, cartParts.wood);
  box.position.y = 0.34;
  g.add(box);
  for (const z of [-0.28, 0.28]) {
    const wheel = new THREE.Mesh(cartParts.wheel, cartParts.dark);
    wheel.position.set(0, 0.17, z);
    g.add(wheel);
    const shaft = new THREE.Mesh(cartParts.shaft, cartParts.dark);
    shaft.position.set(0.45, 0.3, z * 0.6);
    g.add(shaft);
  }
  g.position.x = -0.85;
  return g;
}

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly overlay: HTMLDivElement;
  private readonly zoneGroup = new THREE.Group();
  private readonly entities = new Map<EntityId, EntityVisual>();
  private readonly floaterEls = new Map<number, HTMLDivElement>();
  private readonly targetRing: THREE.Mesh;
  private readonly autoRing: THREE.Mesh;
  private readonly hoverRing: THREE.Mesh;
  private readonly destination: THREE.Mesh;
  private readonly tombs: THREE.Mesh[] = [];
  /** Porte de faille (2.24) : un anneau violet qui tourne. */
  private readonly riftMesh = new THREE.Mesh(
    new THREE.TorusGeometry(0.9, 0.12, 8, 32),
    new THREE.MeshBasicMaterial({ color: 0xb04cff, transparent: true, opacity: 0.85 }),
  );
  private readonly tombGeometry = new THREE.BoxGeometry(0.35, 0.7, 0.12).translate(0, 0.35, 0);
  private readonly tombMaterial = new THREE.MeshLambertMaterial({ color: COLORS.tomb });
  private readonly raycaster = new THREE.Raycaster();
  private readonly cameraTarget = new THREE.Vector3();
  private cameraInitialized = false;
  /** Incrémenté à chaque changement de zone : un modèle arrivé trop tard est ignoré. */
  private zoneToken = 0;
  private readonly models = new ModelLibrary(MODELS_BASE_URL);
  private zoom = 1;
  private width = 1;
  private height = 1;
  private readonly geometries = {
    player: new THREE.CylinderGeometry(0.28, 0.32, 0.9, 16).translate(0, 0.45, 0),
    monster: new THREE.DodecahedronGeometry(0.36).translate(0, 0.36, 0),
    npc: new THREE.BoxGeometry(0.5, 0.8, 0.5).translate(0, 0.4, 0),
    companion: new THREE.BoxGeometry(0.4, 0.5, 0.4).translate(0, 0.25, 0),
    /** Piège (2.22) : disque plat posé au sol. */
    trap: new THREE.CylinderGeometry(0.3, 0.34, 0.06, 6).translate(0, 0.03, 0),
    /** Zone au sol (2.25) : disque de rayon 1, mis à l'échelle du rayon de la zone. */
    ground: new THREE.CylinderGeometry(1, 1, 0.03, 24).translate(0, 0.015, 0),
    /** Arche : demi-anneau debout. */
    gate: new THREE.TorusGeometry(0.42, 0.09, 8, 20, Math.PI),
    nose: new THREE.ConeGeometry(0.1, 0.25, 8).rotateZ(-Math.PI / 2),
    footRing: new THREE.RingGeometry(0.24, 0.32, 24).rotateX(-Math.PI / 2),
  };

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(COLORS.background);
    container.appendChild(this.renderer.domElement);

    this.overlay = document.createElement("div");
    this.overlay.className = "overlay";
    container.appendChild(this.overlay);

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    this.scene.add(new THREE.HemisphereLight(0xdde8ff, 0x403830, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(10, 20, 4);
    this.scene.add(sun);
    this.scene.add(this.zoneGroup);

    this.targetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.48, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: COLORS.target }),
    );
    this.targetRing.position.y = 0.02;
    this.targetRing.visible = false;
    this.scene.add(this.targetRing);

    this.autoRing = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.56, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: COLORS.autoTarget, transparent: true, opacity: 0.85 }),
    );
    this.autoRing.position.y = 0.025;
    this.autoRing.visible = false;
    this.scene.add(this.autoRing);

    this.hoverRing = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.47, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: COLORS.hover, transparent: true, opacity: 0.7 }),
    );
    this.hoverRing.position.y = 0.03;
    this.hoverRing.visible = false;
    this.scene.add(this.hoverRing);

    this.destination = new THREE.Mesh(
      new THREE.RingGeometry(0.15, 0.3, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: COLORS.destination, transparent: true, opacity: 0.8 }),
    );
    this.destination.visible = false;
    this.scene.add(this.destination);

    this.resize();
  }

  resize(): void {
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(this.width, this.height);
    this.updateProjection();
  }

  /** Zoom par la molette, borné. */
  zoomBy(factor: number): void {
    this.zoom = Math.min(2.5, Math.max(0.5, this.zoom * factor));
    this.updateProjection();
  }

  setZone(zone: ZoneInfo): void {
    for (const child of [...this.zoneGroup.children]) {
      this.zoneGroup.remove(child);
      if (child instanceof THREE.InstancedMesh) child.dispose();
    }
    const token = ++this.zoneToken;
    const theme = themeFor(zone.id);

    // Sol et eau : un pavé plat par tuile, l'eau un peu plus bas.
    const flat: Array<{ x: number; y: number; color: number; top: number }> = [];
    for (let y = 0; y < zone.height; y++) {
      for (let x = 0; x < zone.width; x++) {
        const kind = tileKind(zone, x, y);
        if (kind === "water") flat.push({ x, y, color: theme.water, top: -0.08 });
        else flat.push({ x, y, color: theme.floor[(x + y) % 2], top: 0 });
      }
    }
    const floor = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.2, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.max(1, flat.length));
    floor.count = flat.length;
    const m = new THREE.Matrix4();
    const color = new THREE.Color();
    flat.forEach((t, i) => {
      floor.setMatrixAt(i, m.makeTranslation(t.x + 0.5, t.top - 0.1, t.y + 0.5));
      floor.setColorAt(i, color.setHex(t.color));
    });
    this.zoneGroup.add(floor);

    // Décor : modèles glTF quand ils existent, sinon cubes d'obstacle.
    const groups = new Map<string, { file: string; entry: DecorModelFiles; items: DecorPlacement[] }>();
    const fallback: DecorPlacement[] = [];
    for (const p of planDecor(zone)) {
      const entry = DECOR_MANIFEST[p.model];
      if (entry.files.length === 0) {
        if (p.blocking) fallback.push(p);
        continue;
      }
      const file = entry.files[p.variant % entry.files.length]!;
      const key = `${p.model}|${file}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { file, entry, items: [] }));
      g.items.push(p);
    }
    this.addObstacleCubes(fallback);
    for (const g of groups.values()) {
      void this.models.load(g.file).then((model) => {
        if (token !== this.zoneToken) return;
        if (!model) {
          this.addObstacleCubes(g.items.filter((p) => p.blocking));
          return;
        }
        const fit = Math.min(g.entry.size, g.entry.maxHeight / Math.max(model.height, 1e-6));
        const turn = g.entry.turn ?? 0;
        const instances = g.items.map((p) => ({ x: p.x, z: p.y, rotation: p.rotation + turn, scale: p.scale * fit }));
        for (const mesh of instantiate(model, instances, theme.tint, theme.lift)) this.zoneGroup.add(mesh);
      });
    }
    this.cameraInitialized = false;
  }

  /** Repli : un cube par obstacle (vert sombre pour un arbre, gris pour le reste). */
  private addObstacleCubes(items: DecorPlacement[]): void {
    if (items.length === 0) return;
    const cubes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), items.length);
    const m = new THREE.Matrix4();
    const color = new THREE.Color();
    items.forEach((p, i) => {
      cubes.setMatrixAt(i, m.makeTranslation(Math.floor(p.x) + 0.5, 0.5, Math.floor(p.y) + 0.5));
      const tree = p.model === "tree" || p.model === "pine" || p.model === "deadTree";
      cubes.setColorAt(i, color.setHex(tree ? COLORS.tree : COLORS.wall));
    });
    this.zoneGroup.add(cubes);
  }

  render(view: RenderView): void {
    const seen = new Set<EntityId>();
    for (const e of view.entities) {
      seen.add(e.id);
      this.updateEntity(e, view);
    }
    for (const [id, v] of this.entities) {
      if (!seen.has(id)) this.removeEntity(id, v);
    }

    const target = view.target ? view.entities.find((e) => e.id === view.target) : undefined;
    this.targetRing.visible = !!target;
    if (target) this.targetRing.position.set(target.pos.x, 0.02, target.pos.y);
    const auto = view.autoTarget && !view.isDead(view.autoTarget) ? view.entities.find((e) => e.id === view.autoTarget) : undefined;
    this.autoRing.visible = !!auto;
    if (auto) this.autoRing.position.set(auto.pos.x, 0.025, auto.pos.y);
    const hovered = view.hovered && view.hovered !== view.target ? view.entities.find((e) => e.id === view.hovered) : undefined;
    this.hoverRing.visible = !!hovered;
    if (hovered) this.hoverRing.position.set(hovered.pos.x, 0.03, hovered.pos.y);
    this.destination.visible = !!view.moveTarget;
    if (view.moveTarget) {
      this.destination.position.set(view.moveTarget.x, 0.03, view.moveTarget.y);
      const pulse = 1 + 0.25 * Math.sin(view.now / 180);
      this.destination.scale.set(pulse, 1, pulse);
    }

    this.updateTombs(view.tombs ?? []);
    this.updateRift(view.rift ?? null);

    const me = view.you ? view.entities.find((e) => e.id === view.you) : undefined;
    if (me) this.follow(me.pos);
    this.updateProjection();
    this.renderer.render(this.scene, this.camera);

    this.updateLabels(view);
    this.updateFloaters(view);
  }

  /** Entité sous le pointeur (coordonnées client), ou null. */
  pick(clientX: number, clientY: number, filter?: (kind: EntityKind) => boolean): EntityId | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const bodies: THREE.Object3D[] = [];
    // Les pièges (2.22) et zones au sol (2.25) ne se sélectionnent pas.
    for (const v of this.entities.values()) if (v.kind !== "trap" && v.kind !== "ground" && (!filter || filter(v.kind))) bodies.push(v.body);
    const hit = this.raycaster.intersectObjects(bodies, false)[0];
    return (hit?.object.userData.entityId as EntityId | undefined) ?? null;
  }

  dispose(): void {
    for (const [id, v] of this.entities) this.removeEntity(id, v);
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.overlay.remove();
  }

  private updateProjection(): void {
    const h = VIEW_HEIGHT / this.zoom;
    const w = h * (this.width / this.height);
    this.camera.left = -w / 2;
    this.camera.right = w / 2;
    this.camera.top = h / 2;
    this.camera.bottom = -h / 2;
    this.camera.updateProjectionMatrix();
  }

  private follow(pos: Vec2): void {
    const goal = new THREE.Vector3(pos.x, 0, pos.y);
    if (!this.cameraInitialized) {
      this.cameraTarget.copy(goal);
      this.cameraInitialized = true;
    } else {
      this.cameraTarget.lerp(goal, 0.15);
    }
    const d = CAMERA_DISTANCE / Math.sqrt(3);
    this.camera.position.set(this.cameraTarget.x + d, d, this.cameraTarget.z + d);
    this.camera.lookAt(this.cameraTarget);
  }

  private updateEntity(e: EntityState, view: RenderView): void {
    let v = this.entities.get(e.id);
    if (!v || v.kind !== e.kind) {
      if (v) this.removeEntity(e.id, v);
      v = this.createEntity(e);
      this.entities.set(e.id, v);
    }
    const dead = view.isDead(e.id);
    const tagger = view.taggedByOther(e);
    const evading = e.evading === true;
    const mate = e.kind === "player" && e.id !== view.you && (view.isPartyMember?.(e.id) ?? false);
    const boss = view.isBoss?.(e) ?? false;
    v.group.scale.setScalar(boss ? 1.8 : 1);
    // Zone au sol (2.25) : disque à son rayon, translucide, teinté selon le type.
    if (e.ground) v.body.scale.set(e.ground.radius, 1, e.ground.radius);
    const base = e.ground ? GROUND_COLORS[e.ground.type] : boss ? COLORS.boss : e.id === view.you ? COLORS.self : mate ? COLORS.partyMember : evading ? COLORS.evading : tagger !== null ? COLORS.taggedOther : COLORS[e.kind];
    v.material.color.setHex(dead ? COLORS.dead : base);
    // Monstre camouflé (contrat 2.8) : presque transparent, sans étiquette.
    const hidden = e.hidden === true;
    v.material.transparent = hidden || !!e.ground;
    v.material.opacity = hidden ? 0.15 : e.ground ? 0.45 : 1;
    v.label.style.visibility = hidden ? "hidden" : "";
    v.label.classList.toggle("tagged-other", tagger !== null);
    v.label.classList.toggle("evading", evading);
    const debuffs = debuffText(e.debuffs);
    const ailments = ailmentText(e.ailments);
    v.tagEl.textContent = evading ? "rentre chez lui" : [tagger !== null ? `à ${tagger}` : "", ailments, debuffs].filter(Boolean).join(" · ");
    v.group.position.set(e.pos.x, 0, e.pos.y);
    // facing en radians dans le plan monde : (cos f, sin f) → rotation.y = -f.
    this.updateCharacter(e, v, view, dead, hidden);
    // Avec un modèle animé, la mort est jouée par le clip : on ne couche pas le groupe.
    v.group.rotation.set(0, -e.facing, dead && !v.character ? Math.PI / 2.4 : 0);
    // Chariot du marchand (2.16), caché à la mort et quand le joueur est camouflé.
    if (e.cart && !v.cart) {
      v.cart = makeCart();
      v.group.add(v.cart);
    }
    if (v.cart) v.cart.visible = !!e.cart && !dead && !hidden;
    // Échoppe (2.17) : enseigne au-dessus du nom, « (absent) » pour un vendeur hors ligne.
    const sign = e.vending && !dead && !hidden ? `🛒 ${e.vending}${e.offline ? " · absent" : ""}` : "";
    if (v.signEl.textContent !== sign) v.signEl.textContent = sign;
    v.signEl.hidden = sign === "";
    v.signEl.title = sign ? `Échoppe de ${e.name} : cliquer pour voir` : "";
    // Plumes de cygne (Valkyrie, contrat 2.11) : une puce par plume.
    const spheres = e.spheres ? ` ${"◆".repeat(e.spheres)}` : "";
    v.nameEl.textContent = e.kind === "npc" || e.kind === "gate" || e.kind === "trap" || e.kind === "ground" ? e.name : `${e.name} · ${e.level}${spheres}`;
    const ratio = e.maxHp > 0 ? Math.max(0, Math.min(1, e.hp / e.maxHp)) : 0;
    v.hpFill.style.width = `${ratio * 100}%`;
    v.hpFill.className = `hp-fill ${ratio > 0.5 ? "high" : ratio > 0.25 ? "mid" : "low"}`;
  }

  private createEntity(e: EntityState): EntityVisual {
    const material = new THREE.MeshLambertMaterial({ color: COLORS[e.kind] });
    const body = new THREE.Mesh(this.geometries[e.kind], material);
    body.userData.entityId = e.id;
    const nose = new THREE.Mesh(this.geometries.nose, material);
    nose.position.set(0.38, 0.4, 0);
    nose.visible = e.kind !== "gate" && e.kind !== "trap" && e.kind !== "ground";
    const footRing = new THREE.Mesh(this.geometries.footRing, material);
    footRing.position.y = 0.015;
    footRing.visible = false;
    const group = new THREE.Group();
    group.add(body, nose, footRing);
    this.scene.add(group);

    const label = document.createElement("div");
    label.className = `label label-${e.kind}`;
    const nameEl = document.createElement("span");
    nameEl.className = "label-name";
    const bar = document.createElement("div");
    bar.className = "hp-bar";
    const hpFill = document.createElement("div");
    hpFill.className = "hp-fill high";
    bar.appendChild(hpFill);
    // PNJ, portes et pièges n'ont pas de PV à montrer.
    bar.hidden = e.kind === "npc" || e.kind === "gate" || e.kind === "trap" || e.kind === "ground";
    const tagEl = document.createElement("span");
    tagEl.className = "label-tag";
    // Enseigne d'échoppe (2.17) : seul élément cliquable de l'étiquette.
    const signEl = document.createElement("button");
    signEl.type = "button";
    signEl.className = "label-sign";
    signEl.dataset.vendor = e.id;
    signEl.hidden = true;
    label.append(signEl, nameEl, bar, tagEl);
    this.overlay.appendChild(label);
    return { group, body, nose, material, kind: e.kind, label, hpFill, nameEl, tagEl, signEl, modelFile: null, character: null, footRing, cart: null };
  }

  /** Modèle animé selon la classe active : chargement, changement de classe, animation. */
  private updateCharacter(e: EntityState, v: EntityVisual, view: RenderView, dead: boolean, hidden: boolean): void {
    const spec = entityModelFor(e);
    const file = spec?.file ?? null;
    if (file !== v.modelFile) {
      this.detachCharacter(v);
      v.modelFile = file;
      if (spec) {
        void this.models.loadCharacter(spec.file).then((model) => {
          // Entité partie ou classe changée entre-temps : on ignore.
          if (!model || this.entities.get(e.id) !== v || v.modelFile !== spec.file || v.character) return;
          const root = cloneCharacter(model, spec.height, spec.turn);
          v.character = new CharacterAnimator(root, model.animations, performance.now(), spec.walkSpeed);
          v.group.add(root);
        });
      }
    }
    const c = v.character;
    v.body.visible = !c;
    v.nose.visible = !c && e.kind !== "gate" && e.kind !== "trap" && e.kind !== "ground";
    v.footRing.visible = !!c;
    if (!c) return;
    c.setOpacity(hidden ? 0.15 : 1);
    c.update({ now: view.now, pos: e.pos, dead, cue: view.cues?.(e.id), sitting: !!e.sitting });
  }

  private detachCharacter(v: EntityVisual): void {
    if (!v.character) return;
    v.group.remove(v.character.root);
    v.character.dispose();
    v.character = null;
  }

  /** Porte de faille dressée au point de la faille ; elle tourne lentement. */
  private updateRift(pos: Vec2 | null): void {
    if (!this.riftMesh.parent) this.scene.add(this.riftMesh);
    this.riftMesh.visible = !!pos;
    if (!pos) return;
    this.riftMesh.position.set(pos.x, 1, pos.y);
    this.riftMesh.rotation.y = (performance.now() / 1500) % (Math.PI * 2);
  }

  /** Une stèle par boss mort, au lieu de sa mort. */
  private updateTombs(tombs: Vec2[]): void {
    while (this.tombs.length < tombs.length) {
      const m = new THREE.Mesh(this.tombGeometry, this.tombMaterial);
      this.scene.add(m);
      this.tombs.push(m);
    }
    this.tombs.forEach((m, i) => {
      const t = tombs[i];
      m.visible = !!t;
      if (t) m.position.set(t.x, 0, t.y);
    });
  }

  private removeEntity(id: EntityId, v: EntityVisual): void {
    this.scene.remove(v.group);
    this.detachCharacter(v);
    v.material.dispose();
    v.label.remove();
    this.entities.delete(id);
  }

  /** Projette un point monde (x, hauteur, y) en pixels dans le conteneur. */
  private toScreen(pos: Vec2, height: number): { x: number; y: number } {
    const p = new THREE.Vector3(pos.x, height, pos.y).project(this.camera);
    return { x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height };
  }

  private updateLabels(view: RenderView): void {
    for (const e of view.entities) {
      const v = this.entities.get(e.id);
      if (!v) continue;
      const s = this.toScreen(e.pos, 1.15);
      v.label.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
      v.label.classList.toggle("is-self", e.id === view.you);
      v.label.classList.toggle("is-dead", view.isDead(e.id));
    }
  }

  private updateFloaters(view: RenderView): void {
    const alive = new Set<number>();
    for (const f of view.floaters) {
      alive.add(f.id);
      let el = this.floaterEls.get(f.id);
      if (!el) {
        el = document.createElement("div");
        el.className = `floater floater-${f.kind}`;
        el.textContent = f.text;
        this.overlay.appendChild(el);
        this.floaterEls.set(f.id, el);
      }
      const age = Math.min(1, (view.now - f.born) / FLOATER_LIFETIME_MS);
      const s = this.toScreen(f.pos, 1.4);
      el.style.transform = `translate(${s.x}px, ${s.y - age * 40}px) translate(-50%, -100%)`;
      el.style.opacity = String(1 - age * age);
    }
    for (const [id, el] of this.floaterEls) {
      if (!alive.has(id)) {
        el.remove();
        this.floaterEls.delete(id);
      }
    }
  }
}
