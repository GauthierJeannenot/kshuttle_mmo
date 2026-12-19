/**
 * Passerelle WebSocket : connexions, poignée de main, validation, limitation de débit,
 * boucle de simulation à pas fixe et diffusion des instantanés et événements.
 */

import { createServer, type Server as HttpServer } from "node:http";
import { WebSocketServer, WebSocket, type RawData } from "ws";
import { AccountApi, type AccountApiOptions } from "./accounts.ts";
import {
  CLOSE_CODES,
  LIMITS,
  PROTOCOL_VERSION,
  RIFT,
  SERVER_TICK_HZ,
  SNAPSHOT_HZ,
  type ClientMessage,
  type EntityId,
  type PartyState,
  type RejectReason,
  type ServerMessage,
  type ZoneId,
} from "../../shared/protocol.ts";
import { starterCharacterData } from "./character.ts";
import { config } from "./config.ts";
import { DEFAULT_JOB } from "./content/progression.ts";
import { shopOffers } from "./content/shop.ts";
import { referenceBuildInfos } from "./content/reference-builds.ts";
import { skillInfos } from "./content/skills.ts";
import { ForgeRanking } from "./forge-ranking.ts";
import { homunSkillInfos } from "./homunculus.ts";
import { PartyManager, type PartyChanges, type PartyResult } from "./party.ts";
import type { CharacterRecord, CharacterStore } from "./persistence.ts";
import { TokenBucket } from "./rateLimit.ts";
import { parseClientMessage } from "./validate.ts";
import { World, type Player, type ZoneTransfer } from "./world.ts";
import { checkGateLinks, createAllZones, type Zone } from "./zone.ts";

/** Au-delà de ce volume en attente d'envoi, un client lent ne reçoit plus d'instantanés. */
const MAX_BUFFERED_BYTES = 1 << 20;
const TICK_MS = 1000 / SERVER_TICK_HZ;
/** Rafraîchissement de l'état des groupes (PV des coéquipiers) : 4 fois par seconde au plus. */
const PARTY_REFRESH_TICKS = Math.max(1, Math.round(SERVER_TICK_HZ / 4));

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
  /** Zone (simulation) où se trouve le joueur. */
  world: World | null;
  /** Dernier état de groupe envoyé (JSON), pour n'envoyer `party` qu'aux changements. */
  lastParty: string;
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
  /** Zones du serveur, la zone de départ en premier (par défaut : toutes les zones du jeu). */
  zones?: Zone[];
  /** Raccourci des tests : une seule zone. */
  zone?: Zone;
  logger?: Logger;
  /** Options transmises à la simulation (aléa déterministe, monstres...). */
  rng?: () => number;
  spawnMonsters?: boolean;
  /** Ne pas lancer la boucle de ticks (les tests appellent `runTick` eux-mêmes). */
  manualTicks?: boolean;
  /**
   * Comptes : stockage, débit et blocage après échecs (réglables pour les tests). Sans `accounts`,
   * l'API `/api` répond 404.
   */
  accounts?: Pick<AccountApiOptions, "store" | "rate" | "lockout">;
  /**
   * Mode invité (tests et développement local uniquement) : `hello` sans jeton de compte crée un
   * personnage anonyme, comme avant les comptes. Désactivé en production : il faut un compte.
   */
  allowGuests?: boolean;
}

export class GameServer {
  /** Une simulation par zone. */
  readonly worlds = new Map<ZoneId, World>();
  /** Zone de départ des nouveaux personnages. */
  readonly world: World;
  private readonly store: CharacterStore;
  private readonly logger: Logger;
  private readonly sessions = new Set<Session>();
  /** Joueurs en jeu, par identifiant de personnage. */
  private readonly byCharacter = new Map<number, Session>();
  private readonly byPlayer = new Map<string, Session>();
  /** Vendeurs hors ligne (2.17) : restés dans le monde sans connexion, par identifiant de personnage. */
  private readonly offlineVendors = new Map<number, { world: World; player: Player; record: CharacterRecord }>();
  /** Actions acceptées échoppe ouverte (2.17) ; `move` est accepté mais n'a pas d'effet. */
  private static readonly VENDING_ALLOWED: ReadonlySet<ClientMessage["t"]> = new Set<ClientMessage["t"]>([
    "move",
    "vend_close",
    "chat",
    "party_invite",
    "party_answer",
    "party_leave",
    "party_kick",
    "ping",
  ]);
  private wss: WebSocketServer | null = null;
  private http: HttpServer | null = null;
  private readonly api: AccountApi | null;
  private readonly allowGuests: boolean;
  private tickTimer: NodeJS.Timeout | null = null;
  private autosaveTimer: NodeJS.Timeout | null = null;
  /** Ticks avant la prochaine faille (2.25), décomptés par `runTick`. */
  private ticksToRift = Math.round((RIFT.firstDelayMs / 1000) * SERVER_TICK_HZ);
  /** Heure (performance.now) prévue du prochain tick. */
  private nextTickAt = 0;
  private running = false;
  private readonly port: number;
  private readonly manualTicks: boolean;
  /** Groupes de joueurs, communs à toutes les zones. */
  readonly parties = new PartyManager();
  /** Classement des forgerons, commun à toutes les zones (2.16). */
  readonly forgeRanking = new ForgeRanking();

  constructor(options: GameServerOptions) {
    this.port = options.port;
    this.store = options.store;
    this.logger = options.logger ?? consoleLogger;
    this.manualTicks = options.manualTicks ?? false;
    this.allowGuests = options.allowGuests ?? false;
    const zones = options.zones ?? (options.zone ? [options.zone] : createAllZones());
    checkGateLinks(zones);
    for (const zone of zones) {
      this.worlds.set(
        zone.info.id,
        new World(zone, {
          rng: options.rng,
          spawnMonsters: options.spawnMonsters,
          partyOf: (id) => this.parties.partyOf(id)?.members ?? null,
          log: (msg) => this.logger.info(msg),
          forgeRanking: this.forgeRanking,
        }),
      );
    }
    this.world = this.worlds.get(zones[0]!.info.id)!;
    this.api = options.accounts
      ? new AccountApi({
          store: options.accounts.store,
          rate: options.accounts.rate,
          lockout: options.accounts.lockout,
          starter: (job) => starterCharacterData(this.world.zone.info.id, this.world.zone.playerSpawn, job),
          logger: this.logger,
          guests: this.allowGuests,
        })
      : null;
  }

  /** Démarre l'écoute et la boucle de simulation. Renvoie le port effectif. */
  async start(): Promise<number> {
    // Classement des forgerons sauvegardé (2.16), avant tout joueur.
    if (this.store.forgeRanking) this.forgeRanking.seed(await this.store.forgeRanking());
    // Un seul port : l'API HTTP des comptes (/api/...) et le WebSocket du jeu (toute autre adresse).
    const http = createServer((req, res) => {
      if (this.api && req.url?.startsWith("/api/")) {
        void this.api.handle(req, res);
        return;
      }
      res.writeHead(req.url?.startsWith("/api/") ? 404 : 426, { "Content-Type": "text/plain; charset=utf-8" }).end(
        req.url?.startsWith("/api/") ? "comptes désactivés" : "WebSocket attendu",
      );
    });
    const wss = new WebSocketServer({ server: http, maxPayload: config.network.maxPayloadBytes });
    this.wss = wss;
    this.http = http;
    await new Promise<void>((resolve, reject) => {
      http.once("listening", resolve);
      http.once("error", reject);
      http.listen(this.port);
    });
    wss.on("connection", (ws) => this.onConnection(ws));
    await this.restoreVendors();

    this.running = true;
    if (!this.manualTicks) {
      this.nextTickAt = performance.now() + TICK_MS;
      this.scheduleTick();
    }
    this.autosaveTimer = setInterval(() => void this.saveAll(), config.persistence.autosaveMs);

    const address = http.address();
    const port = typeof address === "object" && address ? address.port : this.port;
    this.logger.info(`à l'écoute sur ws://localhost:${port} (protocole ${PROTOCOL_VERSION}, ${SERVER_TICK_HZ} ticks/s, zones ${[...this.worlds.values()].map((w) => w.zone.info.name).join(", ")})`);
    return port;
  }

  /** Remet en jeu, hors ligne, les échoppes ouvertes au dernier arrêt du serveur (2.17). */
  private async restoreVendors(): Promise<void> {
    let records: CharacterRecord[];
    try {
      records = await this.store.loadVendors();
    } catch (err) {
      this.logger.error("échoppes hors ligne : chargement impossible", err);
      return;
    }
    for (const record of records) {
      if (this.byCharacter.has(record.id) || this.offlineVendors.has(record.id)) continue;
      const world = this.worlds.get(record.data.zone);
      if (!world || !(record.data.hp > 0)) continue;
      const player = world.addPlayer({ characterId: record.id, name: record.name, data: record.data });
      world.setOffline(player.id, true);
      this.offlineVendors.set(record.id, { world, player, record });
    }
    if (records.length > 0) this.logger.info(`échoppes hors ligne remises en jeu : ${this.offlineVendors.size}`);
  }

  /** Retire du monde un vendeur hors ligne (échoppe fermée) et le sauvegarde. */
  private dropOfflineVendor(characterId: number): void {
    const v = this.offlineVendors.get(characterId);
    if (!v) return;
    this.offlineVendors.delete(characterId);
    v.world.removePlayer(v.player.id);
    void this.store
      .save(characterId, structuredClone(v.player.data))
      .catch((err) => this.logger.error(`sauvegarde de ${v.record.name} impossible`, err));
  }

  /** Arrête le serveur proprement : sauvegarde les personnages, ferme les connexions (4006). */
  async stop(): Promise<void> {
    this.running = false;
    if (this.tickTimer) clearTimeout(this.tickTimer);
    if (this.autosaveTimer) clearInterval(this.autosaveTimer);
    this.tickTimer = this.autosaveTimer = null;
    await this.saveAll();
    for (const s of [...this.sessions]) {
      this.endSession(s, false);
      s.ws.close(CLOSE_CODES.serverShutdown, "arrêt du serveur");
    }
    const wss = this.wss;
    this.wss = null;
    if (wss) {
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }
    const http = this.http;
    this.http = null;
    if (http) {
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    }
  }

  // -------------------------------------------------------------------------
  // Boucle de simulation
  // -------------------------------------------------------------------------

  /**
   * Boucle à pas fixe qui rattrape le temps réel. Chaque tick a une heure prévue
   * (`nextTickAt`, espacées de 50 ms) ; le minuteur vise la prochaine, et au réveil on
   * exécute tous les ticks dus. Les minuteurs de Windows (granularité ~15,6 ms) réveillent
   * en retard : le rattrapage garde 20 ticks par seconde en moyenne. Au-delà de
   * `maxCatchUpTicks` de retard (machine en pause), le retard est abandonné.
   */
  private scheduleTick(): void {
    if (!this.running) return;
    const delay = Math.max(0, this.nextTickAt - performance.now());
    this.tickTimer = setTimeout(() => this.onTimer(), delay);
  }

  private onTimer(): void {
    if (!this.running) return;
    const now = performance.now();
    let ran = 0;
    while (now >= this.nextTickAt && ran < config.loop.maxCatchUpTicks) {
      this.runTick();
      this.nextTickAt += TICK_MS;
      ran++;
    }
    if (now - this.nextTickAt > TICK_MS * config.loop.maxCatchUpTicks) {
      this.logger.warn(`boucle en retard de ${Math.round(now - this.nextTickAt)} ms : retard abandonné`);
      this.nextTickAt = now + TICK_MS;
    }
    this.scheduleTick();
  }

  /**
   * Failles (2.25) : toutes les `RIFT.intervalMs`, une faille s'ouvre dans une zone de chasse tirée au hasard, s'il n'y
   * en a pas déjà une ouverte (sinon on réessaie au tick suivant).
   */
  private scheduleRift(): void {
    if (--this.ticksToRift > 0) return;
    if ([...this.worlds.values()].some((w) => w.riftState())) return;
    const candidates = [...this.worlds.values()].filter((w) => w.canOpenRift());
    this.ticksToRift = Math.round((RIFT.intervalMs / 1000) * SERVER_TICK_HZ);
    const world = candidates[Math.floor(Math.random() * candidates.length)];
    world?.openRift();
  }

  /** Faille ouverte sur le serveur (2.25), ou null. */
  currentRift(): ReturnType<World["riftState"]> {
    for (const w of this.worlds.values()) {
      const rift = w.riftState();
      if (rift) return rift;
    }
    return null;
  }

  /** Un tick de simulation, suivi de la diffusion des événements et, si c'est le moment, d'un instantané. */
  runTick(): void {
    this.scheduleRift();
    // Toutes les zones avancent au même pas : leurs compteurs de ticks restent égaux.
    for (const world of this.worlds.values()) {
      world.step();
      for (const ev of world.drainEvents()) this.broadcastZone(world, ev);
      for (const { to, msg } of world.drainOutbox()) {
        const s = this.byPlayer.get(to);
        if (s) this.send(s, msg);
      }
      for (const msg of world.drainZoneMessages()) this.broadcastZone(world, msg);
      for (const msg of world.drainAnnouncements()) this.broadcastAll(msg);
      for (const id of world.drainDepartures()) {
        const characterId = world.getPlayer(id)?.characterId;
        if (characterId !== undefined) this.dropOfflineVendor(characterId);
      }
    }
    for (const world of this.worlds.values()) {
      for (const t of world.drainTransfers()) this.transfer(world, t);
    }
    this.flushPlayerUpdates();
    if (this.world.tick % PARTY_REFRESH_TICKS === 0) {
      this.applyPartyChanges(this.parties.expire(Date.now()));
      for (const party of this.parties.parties()) for (const id of party.members) this.sendParty(id);
    }

    const ticksPerSnapshot = Math.max(1, Math.round(SERVER_TICK_HZ / SNAPSHOT_HZ));
    if (this.world.tick % ticksPerSnapshot === 0) {
      const serverTime = Date.now();
      for (const world of this.worlds.values()) {
        const members = this.sessionsIn(world);
        if (members.length === 0) continue;
        const entities = world.snapshot();
        for (const s of members) {
          if (s.ws.bufferedAmount > MAX_BUFFERED_BYTES) continue;
          this.send(s, { t: "snapshot", tick: world.tick, serverTime, ackSeq: s.player!.ackSeq, entities });
        }
      }
    }
  }

  /** Fait passer un joueur d'une zone à l'autre par une porte. */
  private transfer(from: World, t: ZoneTransfer): void {
    const s = this.byPlayer.get(t.playerId);
    const to = this.worlds.get(t.gate.to);
    const old = from.getPlayer(t.playerId);
    if (!s || !to || !old || s.world !== from) return;
    const arrival = to.zone.gates.find((g) => g.id === t.gate.arrival);
    if (!arrival) return;
    const data = from.syncData(old);
    from.removePlayer(old.id);
    data.zone = to.zone.info.id;
    data.pos = { ...arrival.landing };
    const player = to.addPlayer({ characterId: old.characterId, name: old.name, data });
    // La numérotation des `move` continue : le client ne la remet pas à zéro.
    player.receivedSeq = old.receivedSeq;
    player.ackSeq = old.ackSeq;
    player.cooldowns = old.cooldowns;
    player.globalCooldownUntil = old.globalCooldownUntil - from.time + to.time;
    for (const [skill, until] of player.cooldowns) player.cooldowns.set(skill, until - from.time + to.time);
    // La recharge des potions et leurs soins en cours suivent le joueur (les soins de compétences s'arrêtent).
    player.itemCooldownUntil = old.itemCooldownUntil - from.time + to.time;
    player.hots = old.hots
      .filter((h) => h.item)
      .map((h) => ({ ...h, nextTickAt: h.nextTickAt - from.time + to.time, until: h.until - from.time + to.time }));
    s.world = to;
    s.player = player;
    this.byPlayer.set(player.id, s);
    this.send(s, { t: "zone_change", zone: to.zoneInfo() });
    player.selfDirty = true;
    this.logger.info(`${old.name} (${old.id}) passe de ${from.zone.info.id} à ${to.zone.info.id} (quête auto : ${player.data.quests.auto})`);
  }

  /** Sessions en jeu dans une zone. */
  private sessionsIn(world: World): Session[] {
    return [...this.byPlayer.values()].filter((s) => s.world === world && s.state === "playing");
  }

  /** Messages privés (butin) puis `inventory` et `self` des joueurs modifiés. */
  private flushPlayerUpdates(): void {
    const now = Date.now();
    for (const s of this.byPlayer.values()) {
      const p = s.player!;
      if (p.inventoryDirty) {
        p.inventoryDirty = false;
        this.send(s, { t: "inventory", items: p.data.inventory });
      }
      if (p.storageDirty) {
        p.storageDirty = false;
        this.send(s, { t: "storage", items: p.data.storage });
      }
      if (p.cartDirty) {
        p.cartDirty = false;
        this.send(s, { t: "cart", items: p.data.cart });
      }
      if (p.selfDirty) {
        p.selfDirty = false;
        this.send(s, { t: "self", self: s.world!.selfState(p, now) });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Connexions
  // -------------------------------------------------------------------------

  private onConnection(ws: WebSocket): void {
    const session: Session = {
      ws,
      state: "awaiting_hello",
      bucket: new TokenBucket(LIMITS.messagesPerSecond, LIMITS.messagesBurst),
      chatBucket: new TokenBucket(LIMITS.chatPerSecond, LIMITS.chatBurst),
      lastRateErrorAt: -Infinity,
      droppedCount: 0,
      droppedWindowStart: performance.now(),
      helloTimer: null,
      player: null,
      character: null,
      world: null,
      lastParty: "null",
    };
    this.sessions.add(session);

    session.helloTimer = setTimeout(() => {
      if (session.state === "awaiting_hello") ws.close(CLOSE_CODES.helloTimeout, "hello attendu");
    }, LIMITS.helloTimeoutMs);

    ws.on("message", (data, isBinary) => this.onMessage(session, data, isBinary));
    ws.on("close", () => this.endSession(session, true));
    ws.on("error", (err) => this.logger.warn(`erreur de connexion : ${err.message}`));
  }

  private onMessage(s: Session, data: RawData, isBinary: boolean): void {
    if (s.state === "closed") return;

    if (!s.bucket.take()) {
      this.rejectForRate(s, s.bucket);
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

  private rejectForRate(s: Session, bucket: TokenBucket): void {
    const now = performance.now();
    const rl = config.rateLimit;
    if (now - s.droppedWindowStart > rl.dropWindowMs) {
      s.droppedWindowStart = now;
      s.droppedCount = 0;
    }
    s.droppedCount++;
    if (s.droppedCount > rl.kickAfterDropped) {
      this.logger.warn("connexion fermée : débit excessif");
      s.ws.close(CLOSE_CODES.rateExceeded, "débit excessif");
      return;
    }
    if (now - s.lastRateErrorAt >= rl.errorCooldownMs) {
      s.lastRateErrorAt = now;
      this.sendError(s, "rate_limited", "trop de messages, message ignoré", bucket.retryAfterMs());
    }
  }

  private async handleHello(s: Session, msg: Extract<ClientMessage, { t: "hello" }>): Promise<void> {
    if (msg.protocol !== PROTOCOL_VERSION) {
      this.sendError(s, "protocol_mismatch", `protocole ${PROTOCOL_VERSION} attendu, reçu ${msg.protocol}`);
      s.ws.close(CLOSE_CODES.protocolMismatch, "version de protocole");
      return;
    }
    if (this.byCharacter.size >= config.network.maxPlayers) {
      this.sendError(s, "server_full", "serveur plein", config.network.serverFullRetryMs);
      s.ws.close(CLOSE_CODES.serverFull, "serveur plein");
      return;
    }

    s.state = "joining";
    if (s.helloTimer) clearTimeout(s.helloTimer);

    const zone = this.world.zone;
    let record = msg.token ? await this.store.findByToken(msg.token) : null;
    let token = msg.token;
    if (!record && !this.allowGuests) {
      // Comptes obligatoires : le jeton doit être un jeton de jeu délivré par l'API des comptes.
      this.sendError(s, "unauthorized", "connexion au compte requise");
      s.ws.close(CLOSE_CODES.unauthorized, "compte requis");
      return;
    }
    if (!record) {
      // Mode invité (tests) : jeton absent ou inconnu, nouveau personnage avec un jeton émis par le serveur.
      const created = await this.store.create(msg.name, starterCharacterData(zone.info.id, zone.playerSpawn, msg.job ?? DEFAULT_JOB));
      record = created.record;
      token = created.token;
    }
    // La connexion a pu se fermer pendant l'accès à la base.
    if (s.state !== "joining") return;

    // Même personnage déjà en jeu : la nouvelle connexion le reprend (état en mémoire, plus
    // récent que la base), l'ancienne est fermée avec 4003.
    const previous = this.byCharacter.get(record.id);
    if (previous?.player) {
      record = { ...record, data: previous.world!.syncData(previous.player) };
      this.endSession(previous, false);
      previous.ws.close(CLOSE_CODES.connectedElsewhere, "connecté ailleurs");
    }

    // Vendeur hors ligne (2.17) : on reprend le personnage en jeu, échoppe toujours ouverte.
    const vendor = this.offlineVendors.get(record.id);
    if (vendor) {
      this.offlineVendors.delete(record.id);
      record = { ...record, data: vendor.world.syncData(vendor.player) };
      vendor.world.removePlayer(vendor.player.id);
    }

    // Zone sauvegardée ; zone inconnue (retirée depuis) : zone de départ.
    const world = this.worlds.get(record.data.zone) ?? this.world;
    const player = world.addPlayer({ characterId: record.id, name: record.name, data: record.data });
    s.player = player;
    s.world = world;
    s.character = record;
    s.state = "playing";
    this.byCharacter.set(record.id, s);
    this.byPlayer.set(player.id, s);

    this.send(s, {
      t: "welcome",
      protocol: PROTOCOL_VERSION,
      you: player.id,
      token: token!,
      zone: world.zoneInfo(),
      skills: skillInfos(),
      self: world.selfState(player, Date.now()),
      inventory: player.data.inventory,
      inventorySize: config.player.inventorySlots,
      cart: player.data.cart,
      recipes: world.recipesFor(player.id),
      shop: shopOffers(),
      storage: player.data.storage,
      storageSize: config.player.storageSlots,
      homunSkills: homunSkillInfos(),
      referenceBuilds: referenceBuildInfos(),
      rift: this.currentRift(),
    });
    this.logger.info(`${record.name} (${player.id}) entre dans la zone ${world.zone.info.id}`);
  }

  private handleGameMessage(s: Session, msg: ClientMessage): void {
    const player = s.player!;
    const w = s.world!;
    const reply = (action: ClientMessage["t"], result: "ok" | RejectReason) => {
      if (result !== "ok") this.send(s, { t: "rejected", action, reason: result });
    };
    if (w.isVending(player.id) && !GameServer.VENDING_ALLOWED.has(msg.t)) {
      if (msg.t !== "hello") reply(msg.t, "vending");
      else this.sendError(s, "bad_message", "hello déjà reçu");
      return;
    }
    switch (msg.t) {
      case "hello":
        this.sendError(s, "bad_message", "hello déjà reçu");
        return;
      case "vend_open":
        reply("vend_open", w.vendOpen(player.id, msg.title, msg.entries));
        return;
      case "vend_close":
        reply("vend_close", w.vendClose(player.id));
        return;
      case "vend_browse":
        reply("vend_browse", w.vendBrowse(player.id, msg.vendor));
        return;
      case "vend_buy": {
        const result = w.vendBuy(player.id, msg.vendor, msg.item, msg.quantity, msg.price);
        reply("vend_buy", result);
        if (result === "ok") this.saveTrade(w, player, msg.vendor);
        return;
      }
      case "move":
        w.queueMove(player.id, msg.seq, msg.dir);
        return;
      case "move_to":
        reply("move_to", w.moveTo(player.id, msg.pos));
        return;
      case "use_skill":
        reply("use_skill", w.useSkill(player.id, msg.skill, msg.target));
        return;
      case "use_support":
        reply("use_support", w.useSupport(player.id));
        return;
      case "focus":
        reply("focus", w.setFocus(player.id, msg.target));
        return;
      case "auto_toggle":
        w.setAutoEnabled(player.id, msg.enabled);
        return;
      case "auto_config":
        w.setAutoConfig(player.id, msg.config);
        return;
      case "equip":
        reply("equip", w.equipItem(player.id, msg.item, msg.offhand === true));
        return;
      case "unequip":
        reply("unequip", w.unequipItem(player.id, msg.slot));
        return;
      case "raise_attribute":
        reply("raise_attribute", w.raiseAttribute(player.id, msg.attribute, msg.amount));
        return;
      case "sit":
        reply("sit", w.sit(player.id, msg.sitting));
        return;
      case "set_build":
        reply("set_build", w.setBuild(player.id, msg.build));
        return;
      case "reset_attributes":
        reply("reset_attributes", w.resetAttributePoints(player.id));
        return;
      case "evolve":
        reply("evolve", w.evolveJob(player.id, msg.job));
        return;
      case "learn_skill":
        reply("learn_skill", w.learn(player.id, msg.skill));
        return;
      case "reset_skills":
        reply("reset_skills", w.resetTree(player.id, msg.tree));
        return;
      case "use_item":
        reply("use_item", w.useItem(player.id, msg.item, msg.target));
        return;
      case "buy":
        reply("buy", w.buy(player.id, msg.item, msg.quantity));
        return;
      case "storage_deposit":
        reply("storage_deposit", w.storageTransfer(player.id, "deposit", msg.item, msg.quantity));
        return;
      case "storage_withdraw":
        reply("storage_withdraw", w.storageTransfer(player.id, "withdraw", msg.item, msg.quantity));
        return;
      case "cart_put":
        reply("cart_put", w.cartTransfer(player.id, "put", msg.item, msg.quantity));
        return;
      case "cart_take":
        reply("cart_take", w.cartTransfer(player.id, "take", msg.item, msg.quantity));
        return;
      case "homun_create":
        reply("homun_create", w.homunCreate(player.id, msg.species));
        return;
      case "homun_learn":
        reply("homun_learn", w.homunLearn(player.id, msg.skill));
        return;
      case "homun_evolve":
        reply("homun_evolve", w.homunEvolve(player.id));
        return;
      case "forge_ranking": {
        const ranking = w.forgeRankingFor(player.id);
        if (ranking) this.send(s, ranking);
        return;
      }
      case "quest_claim":
        reply("quest_claim", w.claimQuest(player.id, msg.quest));
        return;
      case "quest_take": {
        const result = w.takeQuests(player.id);
        this.logger.info(`quête auto : ${player.name} (${player.id}) prend les quêtes → ${result}`);
        reply("quest_take", result);
        return;
      }
      case "craft":
        reply("craft", w.craft(player.id, msg.recipe, msg.stars, msg.element));
        return;
      case "refine":
        reply("refine", w.refine(player.id, msg.item));
        return;
      case "forge_affix":
        reply("forge_affix", w.forgeAffix(player.id, msg.item));
        return;
      case "insert_soul":
        reply("insert_soul", w.insertSoul(player.id, msg.soul, msg.item));
        return;
      case "salvage":
        reply("salvage", w.salvage(player.id, msg.item, msg.quantity));
        return;
      case "bonus_toggle":
        reply("bonus_toggle", w.setBonus(player.id, msg.enabled));
        return;
      case "apply_reference_build":
        reply("apply_reference_build", w.applyReferenceBuild(player.id, msg.id));
        return;
      case "quest_auto":
        reply("quest_auto", w.setQuestAuto(player.id, msg.enabled));
        return;
      case "chat":
        if (!s.chatBucket.take()) {
          this.sendError(s, "rate_limited", "chat : trop de messages", s.chatBucket.retryAfterMs());
          return;
        }
        if (msg.channel === "global") this.broadcastAll({ t: "chat", channel: "global", from: player.name, text: msg.text });
        else if (msg.channel === "zone") this.broadcastZone(w, { t: "chat", channel: "zone", from: player.name, text: msg.text });
        else {
          const party = this.parties.partyOf(player.id);
          if (!party) return reply("chat", "no_party");
          for (const id of party.members) {
            const member = this.byPlayer.get(id);
            if (member) this.send(member, { t: "chat", channel: "party", from: player.name, text: msg.text });
          }
        }
        return;
      case "party_invite": {
        const target = this.findOnline(msg.name);
        if (!target) return reply("party_invite", "player_not_found");
        const result = this.parties.invite(player.id, target.player!.id, Date.now());
        if (result.ok) this.send(target, { t: "party_invite", from: player.name });
        this.partyReply(s, "party_invite", result);
        return;
      }
      case "party_answer": {
        const inviter = this.findOnline(msg.from);
        if (!inviter) return reply("party_answer", msg.accept ? "no_invite" : "ok");
        this.partyReply(s, "party_answer", this.parties.answer(player.id, inviter.player!.id, msg.accept, Date.now()));
        return;
      }
      case "party_leave":
        this.partyReply(s, "party_leave", this.parties.leave(player.id));
        return;
      case "party_kick": {
        // Un membre se désigne par son nom ; un nom hors du groupe donne `player_not_found`.
        const wanted = msg.name.toLowerCase();
        const members = this.parties.partyOf(player.id)?.members ?? [];
        const target = members.find((id) => this.byPlayer.get(id)?.player?.name.toLowerCase() === wanted) ?? null;
        this.partyReply(s, "party_kick", this.parties.kick(player.id, target));
        return;
      }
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
      if (this.byPlayer.get(player.id) === s) this.applyPartyChanges(this.parties.disconnect(player.id));
      if (this.byCharacter.get(character.id) === s) this.byCharacter.delete(character.id);
      if (this.byPlayer.get(player.id) === s) this.byPlayer.delete(player.id);
      // Échoppe ouverte (2.17) : le personnage reste dans le monde, hors ligne, et continue de vendre.
      if (s.world && player.data.vending && s.world.getPlayer(player.id) === player) {
        s.world.setOffline(player.id, true);
        this.offlineVendors.set(character.id, { world: s.world, player, record: character });
        void this.store
          .save(character.id, structuredClone(s.world.syncData(player)))
          .catch((err) => this.logger.error(`sauvegarde de ${character.name} impossible`, err));
        this.logger.info(`${character.name} (${player.id}) se déconnecte, échoppe ouverte : vendeur hors ligne`);
        return;
      }
      s.world?.removePlayer(player.id);
      if (save) {
        void this.store
          .save(character.id, structuredClone(player.data))
          .catch((err) => this.logger.error(`sauvegarde de ${character.name} impossible`, err));
      }
      this.logger.info(`${character.name} (${player.id}) quitte la zone`);
    }
  }

  /** Achat en échoppe (2.17) : acheteur et vendeur sauvegardés d'un bloc. */
  private saveTrade(w: World, buyer: Player, vendorId: string): void {
    const vendor = w.getPlayer(vendorId);
    if (!vendor) return;
    const list = [buyer, vendor].map((p) => ({ id: p.characterId, data: structuredClone(w.syncData(p)) }));
    void this.store
      .saveMany(list)
      .catch((err) => this.logger.error(`échoppe : sauvegarde de l'échange ${buyer.name} / ${vendor.name} impossible`, err));
  }

  private async saveAll(): Promise<void> {
    const saves = [
      ...[...this.byCharacter.values()].map((s) => this.store.save(s.character!.id, structuredClone(s.world!.syncData(s.player!)))),
      ...[...this.offlineVendors.entries()].map(([id, v]) => this.store.save(id, structuredClone(v.world.syncData(v.player)))),
    ];
    const results = await Promise.allSettled(saves);
    for (const r of results) {
      if (r.status === "rejected") this.logger.error("sauvegarde périodique en échec", r.reason);
    }
  }

  // -------------------------------------------------------------------------
  // Groupes
  // -------------------------------------------------------------------------

  /** Session en jeu d'un personnage, par son nom (casse ignorée ; le premier trouvé). */
  private findOnline(name: string): Session | undefined {
    const wanted = name.toLowerCase();
    for (const s of this.byPlayer.values()) {
      if (s.state === "playing" && s.player!.name.toLowerCase() === wanted) return s;
    }
    return undefined;
  }

  private partyReply(s: Session, action: ClientMessage["t"], result: PartyResult): void {
    if (!result.ok) {
      this.send(s, { t: "rejected", action, reason: result.reason });
      return;
    }
    this.applyPartyChanges(result.changes);
  }

  /** Prévient les joueurs touchés par un changement de groupe et les inviteurs éconduits. */
  private applyPartyChanges(changes: PartyChanges): void {
    for (const id of changes.touched) this.sendParty(id);
    for (const { inviter, invitee } of changes.declined) {
      // Les départs sont traités avant le retrait de la session : l'invité est encore indexé.
      const from = this.byPlayer.get(inviter);
      const name = this.byPlayer.get(invitee)?.player?.name;
      if (from && name) this.send(from, { t: "party_declined", name });
    }
  }

  /** État du groupe d'un joueur, tel que le contrat le décrit. */
  partyState(id: EntityId): PartyState | null {
    const party = this.parties.partyOf(id);
    if (!party) return null;
    const members = [];
    for (const memberId of party.members) {
      const s = this.byPlayer.get(memberId);
      if (!s?.player || !s.world) continue;
      const p = s.player;
      members.push({
        id: p.id,
        name: p.name,
        level: p.data.level,
        job: p.data.job,
        zone: s.world.zone.info.id,
        hp: p.respawnAt !== null ? 0 : Math.ceil(p.hp),
        maxHp: s.world.maxHpOf(p),
      });
    }
    return { leader: party.leader, members };
  }

  /** Envoie `party` à un joueur si son état de groupe a changé depuis le dernier envoi. */
  private sendParty(id: EntityId): void {
    const s = this.byPlayer.get(id);
    if (!s || s.state !== "playing") return;
    const party = this.partyState(id);
    const json = JSON.stringify(party);
    if (json === s.lastParty) return;
    s.lastParty = json;
    this.send(s, { t: "party", party });
  }

  // -------------------------------------------------------------------------
  // Envoi
  // -------------------------------------------------------------------------

  private send(s: Session, msg: ServerMessage): void {
    if (s.ws.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify(msg));
  }

  private sendError(
    s: Session,
    code: Extract<ServerMessage, { t: "error" }>["code"],
    message: string,
    retryAfterMs?: number,
  ): void {
    this.send(s, retryAfterMs === undefined ? { t: "error", code, message } : { t: "error", code, message, retryAfterMs });
  }

  /** Diffusion aux joueurs d'une zone. */
  private broadcastZone(world: World, msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    for (const s of this.sessionsIn(world)) {
      if (s.ws.readyState === WebSocket.OPEN) s.ws.send(data);
    }
  }

  /** Diffusion à tous les joueurs en jeu, toutes zones confondues. */
  private broadcastAll(msg: ServerMessage): void {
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
