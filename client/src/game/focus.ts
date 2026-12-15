/**
 * Cible prioritaire du combat automatique (`focus`).
 *
 * Le monstre survolé prime ; sans survol, c'est le monstre sélectionné (cliqué).
 * Le survol change à chaque mouvement de souris : on n'envoie que les changements,
 * et pas plus d'un message par `FOCUS_MIN_INTERVAL_MS` (le dernier état finit toujours par partir).
 */
import type { ClientMessage, EntityId } from "../../../shared/protocol";
import { FOCUS_MIN_INTERVAL_MS } from "../config";

export class FocusController {
  hovered: EntityId | null = null;
  selected: EntityId | null = null;
  /** Dernière valeur envoyée au serveur (`undefined` = rien envoyé depuis la connexion). */
  private sent: EntityId | null | undefined = undefined;
  private lastSentAt = -Infinity;

  get effective(): EntityId | null {
    return this.hovered ?? this.selected;
  }

  /**
   * Renvoie le message `focus` à envoyer maintenant, ou null.
   * À appeler à chaque image et après chaque changement de survol ou de sélection.
   */
  poll(now: number): ClientMessage | null {
    const want = this.effective;
    if (want === this.sent) return null;
    // Rien à annuler tant que rien n'a été envoyé.
    if (this.sent === undefined && want === null) return null;
    if (now - this.lastSentAt < FOCUS_MIN_INTERVAL_MS) return null;
    return { t: "focus", target: want };
  }

  /** Le message renvoyé par `poll` est effectivement parti. */
  markSent(msg: ClientMessage, now: number): void {
    if (msg.t !== "focus") return;
    this.sent = msg.target;
    this.lastSentAt = now;
  }

  /** Une entité a disparu ou est morte : on l'oublie. */
  forget(id: EntityId): void {
    if (this.hovered === id) this.hovered = null;
    if (this.selected === id) this.selected = null;
  }

  /** Nouvelle connexion : le serveur ne connaît plus notre focus. */
  reset(): void {
    this.hovered = null;
    this.selected = null;
    this.sent = undefined;
    this.lastSentAt = -Infinity;
  }
}
