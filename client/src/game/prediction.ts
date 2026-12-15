/**
 * Prédiction locale du joueur et réconciliation avec le serveur.
 *
 * Hypothèse de contrat (voir NOTES-PROTOCOLE.md) : pendant le déplacement, le client envoie
 * un `move` par tick serveur, et chaque `move` vaut exactement un tick de déplacement.
 * À la réception d'un instantané, on repart de la position serveur et on rejoue les
 * intentions non encore acquittées (`seq > ackSeq`).
 */
import type { ClientMessage, Vec2 } from "../../../shared/protocol";
import { TICK_MS } from "../config";
import { stepMovement, type ZoneGrid } from "./movement";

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
  private readonly dt = TICK_MS / 1000;

  /** Repart de zéro (nouvelle connexion ou changement de zone). Les `seq` continuent de croître. */
  reset(pos: Vec2 | null = null): void {
    this.pos = pos ? { ...pos } : null;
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
    if (this.pos) this.pos = stepMovement(zone, this.pos, input.dir, this.dt);
    return { t: "move", seq, dir: input.dir };
  }

  /** Réconcilie avec l'état serveur du joueur. */
  reconcile(zone: ZoneGrid, serverPos: Vec2, ackSeq: number): void {
    while (this.pending.length > 0 && this.pending[0]!.seq <= ackSeq) this.pending.shift();
    let p: Vec2 = { x: serverPos.x, y: serverPos.y };
    for (const input of this.pending) p = stepMovement(zone, p, input.dir, this.dt);

    if (this.pos) {
      const ox = this.visualOffset.x + this.pos.x - p.x;
      const oy = this.visualOffset.y + this.pos.y - p.y;
      this.visualOffset = Math.hypot(ox, oy) > SNAP_DISTANCE ? { x: 0, y: 0 } : { x: ox, y: oy };
    }
    this.pos = p;
  }

  /** Résorbe l'écart visuel ; à appeler à chaque image. */
  decayOffset(dtSeconds: number): void {
    const k = Math.exp(-SMOOTHING_RATE * dtSeconds);
    this.visualOffset = { x: this.visualOffset.x * k, y: this.visualOffset.y * k };
  }

  /** Position à afficher (logique + écart visuel). */
  get renderPos(): Vec2 | null {
    if (!this.pos) return null;
    return { x: this.pos.x + this.visualOffset.x, y: this.pos.y + this.visualOffset.y };
  }
}
