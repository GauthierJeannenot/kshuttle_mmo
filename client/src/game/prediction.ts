/**
 * Prédiction locale du joueur et réconciliation avec le serveur.
 *
 * Contrat v2 : pendant le déplacement, le client envoie un `move` par tick serveur, et chaque
 * `move` vaut exactement un tick de déplacement, simulé par `shared/simulation.ts` (`stepMovement`),
 * la même fonction que le serveur.
 * À la réception d'un instantané, on repart de la position serveur et on rejoue les
 * intentions non encore acquittées (`seq > ackSeq`).
 */
import type { ClientMessage, Vec2 } from "../../../shared/protocol";
import { stepMovement, type ZoneGrid } from "../../../shared/simulation";

export interface PendingInput {
  seq: number;
  dir: Vec2;
}

/** Au-delà de cet écart (en tuiles), on téléporte au lieu de lisser. */
const SNAP_DISTANCE = 2;
/** Vitesse de résorption de l'écart visuel (par seconde). */
const SMOOTHING_RATE = 12;

export class Predictor {
  /** Position prédite (logique), en unités de monde. */
  pos: Vec2 | null = null;
  /** Écart visuel restant après une correction, résorbé progressivement. */
  visualOffset: Vec2 = { x: 0, y: 0 };
  readonly pending: PendingInput[] = [];
  private nextSeq = 1;
  /**
   * Position logique avant le dernier tick appliqué. La prédiction avance par pas d'un tick
   * (20 par seconde) alors que l'écran se redessine plus souvent : l'affichage glisse de
   * `prevPos` vers `pos` entre deux ticks, sinon le personnage avance par à-coups.
   */
  private prevPos: Vec2 | null = null;
  /** Avancée (0 à 1) dans le tick en cours, fournie par la boucle client. */
  private alpha = 1;

  /** Repart de zéro (nouvelle connexion ou changement de zone). Les `seq` continuent de croître. */
  reset(pos: Vec2 | null = null): void {
    this.pos = pos ? { ...pos } : null;
    this.prevPos = this.pos ? { ...this.pos } : null;
    this.pending.length = 0;
    this.visualOffset = { x: 0, y: 0 };
  }

  /** Dernier `seq` attribué (0 si aucun). */
  get lastSeq(): number {
    return this.nextSeq - 1;
  }

  /** Applique localement une intention d'un tick et renvoie le message à envoyer. */
  applyInput(zone: ZoneGrid, dir: Vec2): ClientMessage {
    const seq = this.nextSeq++;
    const input = { seq, dir: { x: dir.x, y: dir.y } };
    this.pending.push(input);
    if (this.pos) {
      this.prevPos = this.pos;
      this.pos = stepMovement(zone, this.pos, input.dir);
    }
    return { t: "move", seq, dir: input.dir };
  }

  /** Réconcilie avec l'état serveur du joueur. */
  reconcile(zone: ZoneGrid, serverPos: Vec2, ackSeq: number): void {
    while (this.pending.length > 0 && this.pending[0]!.seq <= ackSeq) this.pending.shift();
    let p: Vec2 = { x: serverPos.x, y: serverPos.y };
    for (const input of this.pending) p = stepMovement(zone, p, input.dir);

    // Sans intention en attente, c'est le serveur qui déplace le joueur (auto-combat, `move_to`) :
    // ce n'est pas une correction de prédiction, on suit sa position sans écart visuel.
    if (this.pos && this.pending.length > 0) {
      const ox = this.visualOffset.x + this.pos.x - p.x;
      const oy = this.visualOffset.y + this.pos.y - p.y;
      this.visualOffset = Math.hypot(ox, oy) > SNAP_DISTANCE ? { x: 0, y: 0 } : { x: ox, y: oy };
    }
    // Le pas en cours d'affichage est décalé comme la position : la glissade entre ticks continue.
    if (this.pos && this.prevPos) {
      this.prevPos = { x: this.prevPos.x + p.x - this.pos.x, y: this.prevPos.y + p.y - this.pos.y };
    } else {
      this.prevPos = { ...p };
    }
    this.pos = p;
  }

  /** Résorbe l'écart visuel ; à appeler à chaque image. */
  decayOffset(dtSeconds: number): void {
    const k = Math.exp(-SMOOTHING_RATE * dtSeconds);
    this.visualOffset = { x: this.visualOffset.x * k, y: this.visualOffset.y * k };
  }

  /** Avancée dans le tick en cours (0 : début, 1 : fin), à donner à chaque image. */
  setTickProgress(alpha: number): void {
    this.alpha = Math.min(1, Math.max(0, alpha));
  }

  /** Position à afficher : glissade entre les deux derniers ticks, plus l'écart visuel. */
  get renderPos(): Vec2 | null {
    if (!this.pos) return null;
    const from = this.prevPos ?? this.pos;
    const a = this.alpha;
    return {
      x: from.x + (this.pos.x - from.x) * a + this.visualOffset.x,
      y: from.y + (this.pos.y - from.y) * a + this.visualOffset.y,
    };
  }
}
