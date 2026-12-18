/**
 * Animation d'un personnage à squelette (three.js `AnimationMixer`).
 *
 * Le client ne décide de rien : il montre la marche quand la position (interpolée depuis le
 * serveur) bouge, l'attaque quand le serveur annonce une compétence lancée, le coup reçu sur un
 * évènement de dégâts, la mort sur l'évènement de mort.
 */
import * as THREE from "three";
import type { Vec2 } from "../../../shared/protocol";
import type { AnimCue } from "../game/anim-cues";
import { CLIPS } from "./character-manifest";

/** Vitesse (tuiles/s) au-delà de laquelle on considère que le personnage marche. */
const MOVING_SPEED = 0.3;
/** Délai (ms) pendant lequel on garde la marche après le dernier mouvement vu (évite le scintillement). */
const MOVING_GRACE_MS = 150;
/** Un évènement plus vieux que ça (ms) n'est pas rejoué (entité apparue après coup). */
const CUE_MAX_AGE_MS = 400;
const FADE_S = 0.12;
/** Fondu plus long pour s'asseoir et se relever. */
const SIT_FADE_S = 0.25;

type ClipKey = keyof typeof CLIPS;

/** Vrai si l'indice `at` est nouveau (après `seen`) et assez récent pour être joué. */
export function freshCue(at: number, seen: number, now: number): boolean {
  return at > seen && now - at <= CUE_MAX_AGE_MS;
}

/**
 * Vitesse de lecture de la marche selon la vitesse au sol, bornée : au-delà de la borne haute,
 * les pieds glissent un peu plutôt que de pédaler.
 */
export function walkTimeScale(speed: number, reference: number): number {
  return Math.min(4, Math.max(0.6, speed / reference));
}

export interface AnimInput {
  now: number;
  pos: Vec2;
  dead: boolean;
  cue: AnimCue | undefined;
  /** Assis (`EntityState.sitting`) : clip `Sit` joué une fois puis figé, si le modèle l'a. */
  sitting?: boolean;
}

export class CharacterAnimator {
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<ClipKey, THREE.AnimationAction>();
  private readonly materials: THREE.Material[] = [];
  private current: THREE.AnimationAction | null = null;
  private oneShotUntil = 0;
  private lastPos: Vec2 | null = null;
  private lastNow = 0;
  private movingUntil = 0;
  private speed = 0;
  private seenAttack = 0;
  private seenHit = 0;
  private wasDead = false;

  constructor(
    readonly root: THREE.Object3D,
    clips: THREE.AnimationClip[],
    now: number,
    /** Vitesse au sol du clip de marche à vitesse normale (tuiles/s). */
    private readonly walkSpeed: number,
  ) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const key of Object.keys(CLIPS) as ClipKey[]) {
      const clip = THREE.AnimationClip.findByName(clips, CLIPS[key]);
      if (clip) this.actions.set(key, this.mixer.clipAction(clip));
    }
    for (const key of ["attack", "hit", "death", "sit"] as const) {
      const a = this.actions.get(key);
      if (!a) continue;
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    // Matériaux propres à cette instance, pour la transparence (camouflage).
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.material = Array.isArray(o.material) ? o.material.map((m) => this.own(m)) : this.own(o.material);
      }
    });
    this.lastNow = now;
    this.play("idle", 0);
  }

  /** À appeler à chaque image. */
  update(input: AnimInput): void {
    const dt = Math.max(0, Math.min(0.25, (input.now - this.lastNow) / 1000));
    this.lastNow = input.now;
    if (this.lastPos && dt > 0) {
      const instant = Math.hypot(input.pos.x - this.lastPos.x, input.pos.y - this.lastPos.y) / dt;
      this.speed = this.speed * 0.7 + instant * 0.3;
      if (instant > MOVING_SPEED) this.movingUntil = input.now + MOVING_GRACE_MS;
    }
    this.lastPos = { ...input.pos };

    if (input.dead) {
      if (!this.wasDead) this.play("death", FADE_S);
      this.wasDead = true;
    } else {
      // Réapparition : on repart du repos.
      if (this.wasDead) this.oneShotUntil = 0;
      this.wasDead = false;
      const cue = input.cue;
      if (cue && freshCue(cue.attackAt, this.seenAttack, input.now)) {
        this.seenAttack = cue.attackAt;
        this.oneShot("attack", input.now);
      } else if (cue && freshCue(cue.hitAt, this.seenHit, input.now)) {
        this.seenHit = cue.hitAt;
        // Un coup reçu n'interrompt pas une attaque en cours.
        if (input.now >= this.oneShotUntil) this.oneShot("hit", input.now);
      }
      if (cue) {
        this.seenAttack = Math.max(this.seenAttack, cue.attackAt);
        this.seenHit = Math.max(this.seenHit, cue.hitAt);
      }
      if (input.now >= this.oneShotUntil && input.sitting && this.actions.has("sit")) {
        this.play("sit", SIT_FADE_S);
      } else if (input.now >= this.oneShotUntil) {
        const moving = input.now < this.movingUntil;
        this.play(moving ? "walk" : "idle", FADE_S);
        const walk = this.actions.get("walk");
        if (walk) walk.timeScale = walkTimeScale(this.speed, this.walkSpeed);
      }
    }
    this.mixer.update(dt);
  }

  setOpacity(opacity: number): void {
    const transparent = opacity < 1;
    for (const m of this.materials) {
      m.transparent = transparent;
      m.opacity = opacity;
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    for (const m of this.materials) m.dispose();
  }

  private oneShot(key: ClipKey, now: number): void {
    const action = this.actions.get(key);
    if (!action) return;
    this.current = null; // force le redémarrage même si c'est déjà le clip courant
    this.play(key, 0.06);
    this.oneShotUntil = now + (action.getClip().duration * 1000) / action.timeScale - FADE_S * 1000;
  }

  private play(key: ClipKey, fade: number): void {
    const next = this.actions.get(key);
    if (!next || next === this.current) return;
    for (const a of this.actions.values()) if (a !== next && a.isRunning()) a.fadeOut(fade);
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    this.current = next;
  }

  private own(m: THREE.Material): THREE.Material {
    const copy = m.clone();
    this.materials.push(copy);
    return copy;
  }
}
