/**
 * État du jeu côté client et traitement des messages serveur, sans rendu ni DOM.
 */
import type { EntityId, EntityState, ServerMessage, Vec2, ZoneInfo } from "../../../shared/protocol";
import { CHAT_HISTORY, INTERPOLATION_DELAY_MS, TICK_MS } from "../config";
import { LatencyTracker } from "./latency";
import { Predictor } from "./prediction";
import { ServerClock, SnapshotBuffer } from "./interpolation";

export interface ChatLine {
  from: string;
  text: string;
  /** Ligne système (connexion, erreurs…) plutôt que message d'un joueur. */
  system?: boolean;
}

export type FloaterKind = "damage" | "death" | "respawn";

/** Texte flottant au-dessus d'une entité (dégâts, mort…). */
export interface Floater {
  id: number;
  kind: FloaterKind;
  text: string;
  pos: Vec2;
  born: number;
}

export const FLOATER_LIFETIME_MS = 1200;

export type ServerErrorCode = Extract<ServerMessage, { t: "error" }>["code"];

export interface GameStateHooks {
  /** Nouveau jeton reçu dans `welcome` : à mémoriser. */
  onToken?: (token: string) => void;
  /** Erreur serveur reçue. */
  onError?: (code: ServerErrorCode, message: string) => void;
}

export class GameState {
  you: EntityId | null = null;
  zone: ZoneInfo | null = null;
  /** Dernier état connu (non interpolé) de chaque entité. */
  latest = new Map<EntityId, EntityState>();
  readonly buffer = new SnapshotBuffer();
  readonly clock = new ServerClock();
  readonly predictor = new Predictor();
  readonly latency = new LatencyTracker();
  readonly chat: ChatLine[] = [];
  floaters: Floater[] = [];
  /** Entités signalées mortes par un `event` et pas encore réapparues. */
  readonly dead = new Set<EntityId>();
  /** Cible sélectionnée par le joueur. */
  target: EntityId | null = null;
  lastTick = -1;
  private floaterSeq = 0;

  constructor(private readonly hooks: GameStateHooks = {}) {}

  handle(msg: ServerMessage, now: number): void {
    switch (msg.t) {
      case "welcome":
        this.you = msg.you;
        this.enterZone(msg.zone);
        this.hooks.onToken?.(msg.token);
        break;
      case "zone_change":
        this.enterZone(msg.zone);
        break;
      case "snapshot":
        this.onSnapshot(msg.tick, msg.ackSeq, msg.entities, now);
        break;
      case "chat":
        this.pushChat({ from: msg.from, text: msg.text });
        break;
      case "event":
        this.onEvent(msg, now);
        break;
      case "pong":
        this.latency.onPong(msg.clientTime, now);
        break;
      case "error":
        this.pushChat({ from: "Serveur", text: `Erreur (${msg.code}) : ${msg.message}`, system: true });
        this.hooks.onError?.(msg.code, msg.message);
        break;
    }
  }

  pushChat(line: ChatLine): void {
    this.chat.push(line);
    if (this.chat.length > CHAT_HISTORY) this.chat.splice(0, this.chat.length - CHAT_HISTORY);
  }

  /** Mon entité telle que le serveur la connaît (dernier instantané). */
  get self(): EntityState | undefined {
    return this.you ? this.latest.get(this.you) : undefined;
  }

  isDead(id: EntityId): boolean {
    const e = this.latest.get(id);
    return this.dead.has(id) || (e !== undefined && e.hp <= 0);
  }

  /** Le joueur peut-il se déplacer (zone connue, position connue, vivant) ? */
  canMove(): boolean {
    return this.zone !== null && this.predictor.pos !== null && this.you !== null && !this.isDead(this.you);
  }

  /**
   * Entités à afficher à l'instant local `localNow` : les autres sont interpolées dans le passé,
   * le joueur est à sa position prédite.
   */
  renderEntities(localNow: number): EntityState[] {
    const serverNow = this.clock.serverNow(localNow);
    const sampled =
      serverNow === null ? new Map(this.latest) : this.buffer.sample(serverNow - INTERPOLATION_DELAY_MS);
    if (this.you) {
      const me = this.latest.get(this.you);
      const pos = this.predictor.renderPos;
      if (me && pos) sampled.set(this.you, { ...me, pos });
    }
    return [...sampled.values()];
  }

  /** Retire les textes flottants expirés. */
  pruneFloaters(now: number): void {
    this.floaters = this.floaters.filter((f) => now - f.born < FLOATER_LIFETIME_MS);
  }

  /** Perte de connexion : on garde le monde affiché mais on oublie la prédiction en cours. */
  onDisconnected(): void {
    this.predictor.reset(null);
    this.clock.reset();
    this.buffer.clear();
    this.latency.reset();
    this.lastTick = -1;
  }

  private enterZone(zone: ZoneInfo): void {
    this.zone = zone;
    this.latest.clear();
    this.buffer.clear();
    this.clock.reset();
    this.dead.clear();
    this.floaters = [];
    this.target = null;
    this.predictor.reset(null);
    this.lastTick = -1;
  }

  private onSnapshot(tick: number, ackSeq: number, entities: EntityState[], now: number): void {
    if (tick <= this.lastTick) return; // instantané en retard ou en double
    this.lastTick = tick;
    this.latest = new Map(entities.map((e) => [e.id, e]));
    this.buffer.push(tick, entities);
    this.clock.observe(tick * TICK_MS, now);

    for (const id of this.dead) {
      const e = this.latest.get(id);
      if (e && e.hp > 0) this.dead.delete(id);
    }
    if (this.target && (!this.latest.has(this.target) || this.isDead(this.target))) this.target = null;

    const me = this.self;
    if (!me || !this.zone) return;
    if (this.predictor.pos === null) {
      this.predictor.reset(me.pos);
      this.predictor.reconcile(this.zone, me.pos, ackSeq);
    } else {
      this.predictor.reconcile(this.zone, me.pos, ackSeq);
    }
  }

  private onEvent(msg: Extract<ServerMessage, { t: "event" }>, now: number): void {
    const target = this.latest.get(msg.target);
    const pos = target ? { ...target.pos } : null;
    switch (msg.kind) {
      case "damage":
        if (pos) this.addFloater("damage", msg.amount !== undefined ? `-${msg.amount}` : "touché", pos, now);
        break;
      case "death":
        this.dead.add(msg.target);
        if (this.target === msg.target) this.target = null;
        if (pos) this.addFloater("death", "K.O.", pos, now);
        if (msg.target === this.you) this.pushChat({ from: "Jeu", text: "Vous êtes K.O.", system: true });
        break;
      case "respawn":
        this.dead.delete(msg.target);
        if (pos) this.addFloater("respawn", "réapparition", pos, now);
        if (msg.target === this.you) {
          // Le serveur nous replace : on repartira de sa position au prochain instantané.
          this.predictor.reset(null);
        }
        break;
    }
  }

  private addFloater(kind: FloaterKind, text: string, pos: Vec2, now: number): void {
    this.floaters.push({ id: ++this.floaterSeq, kind, text, pos, born: now });
  }
}
