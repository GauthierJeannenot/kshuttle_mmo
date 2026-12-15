/**
 * Connexion WebSocket avec reconnexion automatique (délai exponentiel).
 * La fabrique de socket est injectable pour les tests.
 */
import type { ClientMessage, ServerMessage } from "../../../shared/protocol";
import { parseServerMessage } from "./messages";

export type ConnectionStatus = "idle" | "connecting" | "open" | "reconnecting" | "stopped";

/** Sous-ensemble de WebSocket utilisé par le client. */
export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
}

export interface ConnectionOptions {
  url: string;
  /** Message `hello` à envoyer à chaque ouverture (relu à chaque fois : le jeton peut avoir changé). */
  hello: () => ClientMessage;
  onMessage: (msg: ServerMessage) => void;
  onStatus?: (status: ConnectionStatus, detail?: string) => void;
  /** Trame illisible reçue. */
  onBadFrame?: (raw: string) => void;
  createSocket?: (url: string) => SocketLike;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const OPEN = 1;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 15000;

/** Délai avant la n-ième tentative de reconnexion (n ≥ 1). */
export function reconnectDelay(attempt: number): number {
  return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1));
}

export class Connection {
  status: ConnectionStatus = "idle";
  private socket: SocketLike | null = null;
  private attempts = 0;
  private timer: unknown = null;
  private stopped = false;
  private readonly createSocket: (url: string) => SocketLike;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly opts: ConnectionOptions) {
    this.createSocket = opts.createSocket ?? ((url) => new WebSocket(url) as unknown as SocketLike);
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  connect(): void {
    this.stopped = false;
    this.open();
  }

  get isOpen(): boolean {
    return this.socket !== null && this.socket.readyState === OPEN;
  }

  /** Envoie un message si la connexion est ouverte ; renvoie faux sinon (l'intention est perdue). */
  send(msg: ClientMessage): boolean {
    if (!this.socket || this.socket.readyState !== OPEN) return false;
    this.socket.send(JSON.stringify(msg));
    return true;
  }

  /** Arrêt définitif (déconnexion volontaire ou erreur fatale) : plus de reconnexion. */
  stop(detail?: string): void {
    this.stopped = true;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    const s = this.socket;
    this.socket = null;
    if (s) {
      s.onclose = null;
      s.close();
    }
    this.setStatus("stopped", detail);
  }

  private open(): void {
    this.setStatus(this.attempts === 0 ? "connecting" : "reconnecting");
    let socket: SocketLike;
    try {
      socket = this.createSocket(this.opts.url);
    } catch (err) {
      this.scheduleReconnect(String(err));
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      this.attempts = 0;
      this.setStatus("open");
      socket.send(JSON.stringify(this.opts.hello()));
    };
    socket.onmessage = (ev) => {
      const raw = typeof ev.data === "string" ? ev.data : String(ev.data);
      const msg = parseServerMessage(raw);
      if (msg) this.opts.onMessage(msg);
      else this.opts.onBadFrame?.(raw);
    };
    socket.onerror = () => {
      // L'événement `close` suit toujours : la reconnexion y est gérée.
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (!this.stopped) this.scheduleReconnect();
    };
  }

  private scheduleReconnect(detail?: string): void {
    this.attempts++;
    const delay = reconnectDelay(this.attempts);
    this.setStatus("reconnecting", detail ?? `nouvel essai dans ${Math.round(delay / 1000)} s`);
    this.timer = this.setTimer(() => {
      this.timer = null;
      if (!this.stopped) this.open();
    }, delay);
  }

  private setStatus(status: ConnectionStatus, detail?: string): void {
    this.status = status;
    this.opts.onStatus?.(status, detail);
  }
}
