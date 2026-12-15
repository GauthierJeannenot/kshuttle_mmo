/**
 * Passerelle WebSocket : connexions, poignée de main, validation, limitation de débit,
 * boucle de simulation et diffusion des instantanés.
 */

import { WebSocketServer, WebSocket, type RawData } from "ws";
import {
  PROTOCOL_VERSION,
  SERVER_TICK_HZ,
  SNAPSHOT_HZ,
  type ClientMessage,
  type ServerMessage,
} from "../../shared/protocol.ts";
import { config } from "./config.ts";
import type { CharacterRecord, CharacterStore } from "./persistence.ts";
import { TokenBucket } from "./rateLimit.ts";
import { parseClientMessage } from "./validate.ts";
import { World, type Player } from "./world.ts";
import { createTestZone, type Zone } from "./zone.ts";

/** Codes de fermeture WebSocket propres au serveur (plage 4000-4999 réservée aux applications). */
export const CloseCode = {
  protocolMismatch: 4001,
  serverFull: 4002,
  /** Le même personnage s'est reconnecté ailleurs : l'ancienne connexion est fermée. */
  replaced: 4003,
  rateLimited: 4004,
  helloTimeout: 4005,
  shuttingDown: 4006,
} as const;

/** Au-delà de ce volume en attente d'envoi, un client lent ne reçoit plus d'instantanés. */
const MAX_BUFFERED_BYTES = 1 << 20;

type SessionState = "awaiting_hello" | "joining" | "playing" | "closed";

interface Session {
  ws: WebSocket;
  state: SessionState;
  bucket: TokenBucket;
  chatBucket: TokenBucket;
  lastRateErrorAt: number;
  droppedCount: number;
  droppedWindowStart: number;
  helloTimer: NodeJS.Timeout | null;
  player: Player | null;
  character: CharacterRecord | null;
}

export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string, err?: unknown): void;
}

export const consoleLogger: Logger = {
  info: (m) => console.log(`[serveur] ${m}`),
  warn: (m) => console.warn(`[serveur] ${m}`),
  error: (m, e) => console.error(`[serveur] ${m}`, e ?? ""),
};

export const silentLogger: Logger = { info() {}, warn() {}, error() {} };

export interface GameServerOptions {
  port: number;
  store: CharacterStore;
  zone?: Zone;
  logger?: Logger;
  /** Options transmises à la simulation (aléa déterministe, monstres...). */
  rng?: () => number;
  spawnMonsters?: boolean;
}

export class GameServer {
  readonly world: World;
  private readonly store: CharacterStore;
  private readonly logger: Logger;
  private readonly sessions = new Set<Session>();
  /** Joueurs en jeu, par identifiant de personnage. */
  private readonly byCharacter = new Map<number, Session>();
  private wss: WebSocketServer | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  private autosaveTimer: NodeJS.Timeout | null = null;
  private lastTickAt = 0;
  private accumulator = 0;
  private readonly port: number;

  constructor(options: GameServerOptions) {
    this.port = options.port;
    this.store = options.store;
    this.logger = options.logger ?? consoleLogger;
    this.world = new World(options.zone ?? createTestZone(), {
      rng: options.rng,
      spawnMonsters: options.spawnMonsters,
    });
  }

  /** Démarre l'écoute et la boucle de simulation. Renvoie le port effectif. */
  async start(): Promise<number> {
    const wss = new WebSocketServer({ port: this.port, maxPayload: config.network.maxPayloadBytes });
    this.wss = wss;
    await new Promise<void>((resolve, reject) => {
      wss.once("listening", resolve);
      wss.once("error", reject);
    });
    wss.on("connection", (ws) => this.onConnection(ws));

    this.lastTickAt = performance.now();
    this.tickTimer = setInterval(() => this.onTimer(), 1000 / SERVER_TICK_HZ);
    this.autosaveTimer = setInterval(() => void this.saveAll(), config.persistence.autosaveMs);

    const address = wss.address();
    const port = typeof address === "object" && address ? address.port : this.port;
    this.logger.info(`à l'écoute sur ws://localhost:${port} (protocole ${PROTOCOL_VERSION}, ${SERVER_TICK_HZ} ticks/s)`);
    return port;
  }

  /** Arrête le serveur proprement : sauvegarde les personnages, ferme les connexions. */
  async stop(): Promise<void> {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.autosaveTimer) clearInterval(this.autosaveTimer);
    this.tickTimer = this.autosaveTimer = null;
    await this.saveAll();
    for (const s of [...this.sessions]) {
      this.endSession(s, false);
      s.ws.close(CloseCode.shuttingDown, "arrêt du serveur");
    }
    const wss = this.wss;
    this.wss = null;
    if (wss) {
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }
  }

  // -------------------------------------------------------------------------
  // Boucle de simulation
  // -------------------------------------------------------------------------

  private onTimer(): void {
    // Pas de temps fixe : on rattrape le temps réel écoulé, en évitant la spirale de rattrapage.
    const now = performance.now();
    const dt = 1 / SERVER_TICK_HZ;
    this.accumulator = Math.min(this.accumulator + (now - this.lastTickAt) / 1000, dt * 5);
    this.lastTickAt = now;
    while (this.accumulator >= dt) {
      this.accumulator -= dt;
      this.runTick(dt);
    }
  }

  /** Un tick de simulation, suivi de la diffusion des événements et, si c'est le moment, d'un instantané. */
  runTick(dt: number): void {
    this.world.step(dt);
    for (const ev of this.world.drainEvents()) this.broadcast(ev);

    const ticksPerSnapshot = Math.max(1, Math.round(SERVER_TICK_HZ / SNAPSHOT_HZ));
    if (this.world.tick % ticksPerSnapshot === 0) {
      const entities = this.world.snapshot();
      for (const s of this.sessions) {
        if (s.state !== "playing" || !s.player) continue;
        if (s.ws.bufferedAmount > MAX_BUFFERED_BYTES) continue;
        this.send(s, { t: "snapshot", tick: this.world.tick, ackSeq: s.player.ackSeq, entities });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Connexions
  // -------------------------------------------------------------------------

  private onConnection(ws: WebSocket): void {
    const rl = config.rateLimit;
    const session: Session = {
      ws,
      state: "awaiting_hello",
      bucket: new TokenBucket(rl.messagesPerSecond, rl.burst),
      chatBucket: new TokenBucket(rl.chatPerSecond, rl.chatBurst),
      lastRateErrorAt: -Infinity,
      droppedCount: 0,
      droppedWindowStart: performance.now(),
      helloTimer: null,
      player: null,
      character: null,
    };
    this.sessions.add(session);

    session.helloTimer = setTimeout(() => {
      if (session.state === "awaiting_hello") ws.close(CloseCode.helloTimeout, "hello attendu");
    }, config.network.helloTimeoutMs);

    ws.on("message", (data, isBinary) => this.onMessage(session, data, isBinary));
    ws.on("close", () => this.endSession(session, true));
    ws.on("error", (err) => this.logger.warn(`erreur de connexion : ${err.message}`));
  }

  private onMessage(s: Session, data: RawData, isBinary: boolean): void {
    if (s.state === "closed") return;

    if (!s.bucket.take()) {
      this.rejectForRate(s);
      return;
    }
    if (isBinary) {
      this.sendError(s, "bad_message", "seules les trames texte JSON sont acceptées");
      return;
    }
    const parsed = parseClientMessage(rawToString(data));
    if (!parsed.ok) {
      this.sendError(s, "bad_message", parsed.reason);
      return;
    }
    const msg = parsed.msg;

    if (s.state === "awaiting_hello") {
      if (msg.t !== "hello") {
        this.sendError(s, "bad_message", "hello attendu en premier");
        return;
      }
      void this.handleHello(s, msg).catch((err) => {
        this.logger.error("échec de la poignée de main", err);
        s.ws.close(1011, "erreur interne");
      });
      return;
    }
    // Messages reçus pendant le chargement du personnage : ignorés (le client attend `welcome`).
    if (s.state === "joining") return;

    this.handleGameMessage(s, msg);
  }

  private rejectForRate(s: Session): void {
    const now = performance.now();
    const rl = config.rateLimit;
    if (now - s.droppedWindowStart > rl.dropWindowMs) {
      s.droppedWindowStart = now;
      s.droppedCount = 0;
    }
    s.droppedCount++;
    if (s.droppedCount > rl.kickAfterDropped) {
      this.logger.warn("connexion fermée : débit excessif");
      s.ws.close(CloseCode.rateLimited, "débit excessif");
      return;
    }
    if (now - s.lastRateErrorAt >= rl.errorCooldownMs) {
      s.lastRateErrorAt = now;
      this.sendError(s, "rate_limited", "trop de messages, message ignoré");
    }
  }

  private async handleHello(s: Session, msg: Extract<ClientMessage, { t: "hello" }>): Promise<void> {
    if (msg.protocol !== PROTOCOL_VERSION) {
      this.sendError(s, "protocol_mismatch", `protocole ${PROTOCOL_VERSION} attendu, reçu ${msg.protocol}`);
      s.ws.close(CloseCode.protocolMismatch, "version de protocole");
      return;
    }
    if (this.byCharacter.size >= config.network.maxPlayers) {
      this.sendError(s, "server_full", "serveur plein");
      s.ws.close(CloseCode.serverFull, "serveur plein");
      return;
    }

    s.state = "joining";
    if (s.helloTimer) clearTimeout(s.helloTimer);

    const zoneId = this.world.zone.info.id;
    let record = msg.token ? await this.store.findByToken(msg.token) : null;
    let token = msg.token;
    if (!record) {
      // Jeton absent ou inconnu : nouveau personnage, avec un jeton émis par le serveur.
      const created = await this.store.create(msg.name, {
        zone: zoneId,
        pos: this.world.zone.playerSpawn,
        hp: config.player.maxHp,
      });
      record = created.record;
      token = created.token;
    }
    // La connexion a pu se fermer pendant l'accès à la base.
    if (s.state !== "joining") return;

    // Même personnage déjà en jeu : la nouvelle connexion le reprend, l'ancienne est fermée.
    let resumeFrom: { pos: { x: number; y: number }; hp: number } | null = null;
    const previous = this.byCharacter.get(record.id);
    if (previous?.player) {
      resumeFrom = { pos: { ...previous.player.pos }, hp: previous.player.hp };
      this.endSession(previous, false);
      previous.ws.close(CloseCode.replaced, "connecté ailleurs");
    }

    const savedPos = resumeFrom?.pos ?? (record.zone === zoneId ? record.pos : undefined);
    const player = this.world.addPlayer({
      characterId: record.id,
      name: record.name,
      pos: savedPos,
      hp: resumeFrom?.hp ?? record.hp,
    });
    s.player = player;
    s.character = record;
    s.state = "playing";
    this.byCharacter.set(record.id, s);

    this.send(s, { t: "welcome", protocol: PROTOCOL_VERSION, you: player.id, token: token!, zone: this.world.zone.info });
    this.logger.info(`${record.name} (${player.id}) entre dans la zone ${zoneId}`);
  }

  private handleGameMessage(s: Session, msg: ClientMessage): void {
    const player = s.player!;
    switch (msg.t) {
      case "hello":
        this.sendError(s, "bad_message", "hello déjà reçu");
        return;
      case "move":
        this.world.setMove(player.id, msg.seq, msg.dir);
        return;
      case "attack":
        // Refus silencieux (hors de portée, recharge...) : le contrat n'a pas de message pour ça.
        this.world.attack(player.id, msg.target);
        return;
      case "chat":
        if (!s.chatBucket.take()) {
          this.sendError(s, "rate_limited", "chat : trop de messages");
          return;
        }
        this.broadcast({ t: "chat", from: player.name, text: msg.text });
        return;
      case "ping":
        this.send(s, { t: "pong", clientTime: msg.clientTime, serverTime: Date.now() });
        return;
    }
  }

  /** Termine une session : sauvegarde (optionnelle) et retrait du monde. Idempotent. */
  private endSession(s: Session, save: boolean): void {
    if (s.state === "closed") return;
    s.state = "closed";
    if (s.helloTimer) clearTimeout(s.helloTimer);
    this.sessions.delete(s);
    const { player, character } = s;
    if (player && character) {
      if (this.byCharacter.get(character.id) === s) this.byCharacter.delete(character.id);
      this.world.removePlayer(player.id);
      if (save) {
        void this.store
          .save(character.id, { zone: this.world.zone.info.id, pos: player.pos, hp: player.hp })
          .catch((err) => this.logger.error(`sauvegarde de ${character.name} impossible`, err));
      }
      this.logger.info(`${character.name} (${player.id}) quitte la zone`);
    }
  }

  private async saveAll(): Promise<void> {
    const zone = this.world.zone.info.id;
    const saves = [...this.byCharacter.values()].map((s) =>
      this.store.save(s.character!.id, { zone, pos: { ...s.player!.pos }, hp: s.player!.hp }),
    );
    const results = await Promise.allSettled(saves);
    for (const r of results) {
      if (r.status === "rejected") this.logger.error("sauvegarde périodique en échec", r.reason);
    }
  }

  // -------------------------------------------------------------------------
  // Envoi
  // -------------------------------------------------------------------------

  private send(s: Session, msg: ServerMessage): void {
    if (s.ws.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify(msg));
  }

  private sendError(s: Session, code: Extract<ServerMessage, { t: "error" }>["code"], message: string): void {
    this.send(s, { t: "error", code, message });
  }

  private broadcast(msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    for (const s of this.sessions) {
      if (s.state === "playing" && s.ws.readyState === WebSocket.OPEN) s.ws.send(data);
    }
  }
}

function rawToString(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  return data.toString("utf8");
}
