/**
 * Connexion WebSocket avec reconnexion automatique (délai exponentiel).
 * Les codes de fermeture du contrat (`CLOSE_CODES`) décident s'il faut se reconnecter.
 * La fabrique de socket est injectable pour les tests.
 */
import { CLOSE_CODES, type ClientMessage, type ServerMessage } from "../../../shared/protocol";
import { parseServerMessage } from "./messages";

export type ConnectionStatus = "idle" | "connecting" | "open" | "reconnecting" | "stopped";

/** Sous-ensemble de WebSocket utilisé par le client. */
export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
}

export interface ConnectionOptions {
  url: string;
  /** Message `hello` à envoyer à chaque ouverture (relu à chaque fois : le jeton peut avoir changé). */
  hello: () => ClientMessage;
  onMessage: (msg: ServerMessage) => void;
  onStatus?: (status: ConnectionStatus, detail?: string) => void;
  /**
   * Fermeture par le serveur. `fatal` = pas de reconnexion automatique (4001 version incompatible,
   * 4003 connecté ailleurs) : la connexion passe à `stopped`.
   */
  onClose?: (code: number, reason: string, fatal: boolean) => void;
  /** Trame illisible reçue. */
  onBadFrame?: (raw: string) => void;
  createSocket?: (url: string) => SocketLike;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const OPEN = 1;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 15000;

/** Codes de fermeture après lesquels on ne se reconnecte pas tout seul. */
export const FATAL_CLOSE_CODES: ReadonlySet<number> = new Set([
  CLOSE_CODES.protocolMismatch,
  CLOSE_CODES.connectedElsewhere,
  CLOSE_CODES.unauthorized,
]);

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
  /** Délai minimal imposé à la prochaine tentative (`retryAfterMs` d'une erreur serveur). */
  private minNextDelay = 0;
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

  /** Le serveur demande d'attendre avant de réessayer (`server_full`) : s'applique à la prochaine tentative. */
  deferNextAttempt(ms: number): void {
    this.minNextDelay = Math.max(this.minNextDelay, ms);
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
    socket.onclose = (ev) => {
      if (this.socket !== socket) return;
      this.socket = null;
      const code = ev?.code ?? 1006;
      const fatal = FATAL_CLOSE_CODES.has(code);
      this.opts.onClose?.(code, ev?.reason ?? "", fatal);
      if (fatal) {
        this.stop(closeText(code));
        return;
      }
      if (!this.stopped) this.scheduleReconnect(code === CLOSE_CODES.serverFull ? "serveur plein" : undefined);
    };
  }

  private scheduleReconnect(detail?: string): void {
    this.attempts++;
    const delay = Math.max(reconnectDelay(this.attempts), this.minNextDelay);
    this.minNextDelay = 0;
    const wait = `nouvel essai dans ${Math.round(delay / 1000)} s`;
    this.setStatus("reconnecting", detail ? `${detail}, ${wait}` : wait);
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

/** Texte d'un code de fermeture du contrat. */
export function closeText(code: number): string {
  switch (code) {
    case CLOSE_CODES.protocolMismatch:
      return "version incompatible";
    case CLOSE_CODES.serverFull:
      return "serveur plein";
    case CLOSE_CODES.connectedElsewhere:
      return "connecté ailleurs";
    case CLOSE_CODES.rateExceeded:
      return "trop de messages";
    case CLOSE_CODES.helloTimeout:
      return "délai de connexion dépassé";
    case CLOSE_CODES.serverShutdown:
      return "redémarrage du serveur";
    case CLOSE_CODES.unauthorized:
      return "session expirée";
    default:
      return "connexion perdue";
  }
}
