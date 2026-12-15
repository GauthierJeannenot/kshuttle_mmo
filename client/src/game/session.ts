/**
 * Boucle de jeu sans rendu : relie la connexion, l'état et les intentions du joueur.
 * Le rendu et l'interface lisent `state` ; les tests pilotent `tick()` directement.
 */
import type { ClientMessage, EntityId, ServerMessage, Vec2 } from "../../../shared/protocol";
import { PING_INTERVAL_MS, TICK_MS } from "../config";
import { GameState } from "./state";

export interface Sender {
  /** Vrai si un message envoyé maintenant partira réellement. */
  readonly isOpen: boolean;
  send(msg: ClientMessage): boolean;
}

export class GameSession {
  readonly state: GameState;
  private tickAccumulator = 0;
  private lastSentMoving = false;
  private lastPing = -Infinity;

  constructor(
    private readonly sender: Sender,
    hooks: ConstructorParameters<typeof GameState>[0] = {},
  ) {
    this.state = new GameState(hooks);
  }

  onMessage(msg: ServerMessage, now: number): void {
    this.state.handle(msg, now);
  }

  /**
   * Avance la boucle client de `dtMs`. `dir` est la direction monde voulue.
   * Envoie un `move` par tick serveur tant que le joueur se déplace, puis un `move` nul à l'arrêt.
   */
  update(dtMs: number, dir: Vec2, now: number): void {
    this.tickAccumulator = Math.min(this.tickAccumulator + dtMs, TICK_MS * 5);
    while (this.tickAccumulator >= TICK_MS) {
      this.tickAccumulator -= TICK_MS;
      this.tick(dir);
    }
    this.state.predictor.decayOffset(dtMs / 1000);
    this.state.pruneFloaters(now);
    if (now - this.lastPing >= PING_INTERVAL_MS) {
      this.lastPing = now;
      this.sender.send({ t: "ping", clientTime: now });
    }
  }

  /** Un tick d'intention. */
  tick(dir: Vec2): void {
    const s = this.state;
    if (!s.canMove() || !s.zone || !this.sender.isOpen) {
      this.lastSentMoving = false;
      return;
    }
    const moving = dir.x !== 0 || dir.y !== 0;
    if (!moving && !this.lastSentMoving) return;
    this.sender.send(s.predictor.applyInput(s.zone, moving ? dir : { x: 0, y: 0 }));
    this.lastSentMoving = moving;
  }

  attack(target: EntityId): boolean {
    const e = this.state.latest.get(target);
    if (!e || e.kind !== "monster" || this.state.isDead(target)) return false;
    this.state.target = target;
    return this.sender.send({ t: "attack", target });
  }

  chat(text: string): boolean {
    const clean = text.trim();
    if (!clean) return false;
    return this.sender.send({ t: "chat", text: clean });
  }

  onDisconnected(): void {
    this.state.onDisconnected();
    this.lastSentMoving = false;
    this.tickAccumulator = 0;
  }
}
