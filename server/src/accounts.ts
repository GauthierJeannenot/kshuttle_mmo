/**
 * Comptes joueurs : connexion par nom de compte et mot de passe, sessions de compte et personnages
 * rattachés.
 *
 * Les comptes sont créés à la main par l'administrateur (`src/admin.ts`, lancé sur le VPS par
 * `deploy/account.sh`) : il n'y a pas d'inscription par le site (choix de Gauthier, 17/12/2026).
 *
 * Tout passe par une petite API HTTP (`/api/...`) servie sur le même port que le WebSocket ;
 * le contrat WebSocket (`shared/protocol.ts`) ne change pas. Le client obtient, pour le personnage
 * choisi, un jeton de jeu qu'il envoie tel quel dans `hello.token`.
 *
 * Parcours :
 * 1. `GET /api/config` : nombre maximal de personnages, mode invité.
 * 2. `POST /api/auth/login` `{ username, password }` : renvoie un jeton de session (30 jours), le nom
 *    du compte et ses personnages (un seul par compte). Après 5 mauvais mots de passe d'affilée, le
 *    compte est bloqué 15 minutes (en plus de la limite de débit par adresse IP).
 * 3. `GET /api/characters`, `POST /api/characters` `{ name, job }`, `POST /api/characters/:id/token` :
 *    liste, création, jeton de jeu d'un personnage du compte.
 * 4. `POST /api/auth/password` `{ current, next }` : changement de mot de passe par le joueur ; les
 *    autres sessions du compte sont fermées.
 * 5. `POST /api/auth/logout` : ferme la session (et invalide ses jetons de jeu).
 *
 * Authentification : en-tête `Authorization: Bearer <session>`. Pas de cookie, donc pas de CSRF ;
 * le CORS est ouvert pour le développement (client Vite sur un autre port).
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { BASE_CLASSES, type BaseClass, type Job } from "../../shared/protocol.ts";
import type { CharacterData } from "./character.ts";
import type { Logger } from "./gateway.ts";
import { hashPassword, normalizeUsername, passwordProblem, PASSWORD_MAX, verifyDummy, verifyPassword } from "./passwords.ts";
import { TokenBucket } from "./rateLimit.ts";
import { normalizeName } from "./validate.ts";

/** Résumé d'un personnage pour l'écran de sélection. */
export interface CharacterSummary {
  id: number;
  name: string;
  level: number;
  job: Job;
  zone: string;
}

/** Ce qu'il faut pour vérifier une connexion. */
export interface LoginRecord {
  accountId: number;
  passwordHash: string;
  /** Fin du blocage après trop d'échecs, ou null. */
  lockedUntil: Date | null;
}

/** Stockage des comptes : PostgreSQL en vrai (`PgCharacterStore`), en mémoire dans les tests. */
export interface AccountStore {
  /** Crée un compte ; null si le nom est déjà pris. */
  createAccount(username: string, passwordHash: string): Promise<number | null>;
  findLogin(username: string): Promise<LoginRecord | null>;
  /** Compte un échec ; au `max`-ième d'affilée, bloque le compte `lockMs` et remet le compteur à zéro. */
  recordLoginFailure(accountId: number, max: number, lockMs: number): Promise<void>;
  /** Remet le compteur d'échecs à zéro et note la date de connexion. */
  recordLoginSuccess(accountId: number): Promise<void>;
  accountName(accountId: number): Promise<string | null>;
  passwordHashOf(accountId: number): Promise<string | null>;
  /** Remplace le mot de passe, lève le blocage et ferme toutes les sessions sauf `keepSession`. */
  setPassword(accountId: number, passwordHash: string, keepSession: string | null): Promise<void>;
  createSession(accountId: number, expiresAt: Date): Promise<string>;
  /** Compte de la session, si elle existe et n'a pas expiré. */
  findSession(token: string): Promise<number | null>;
  deleteSession(token: string): Promise<void>;
  listCharacters(accountId: number): Promise<CharacterSummary[]>;
  /** Crée un personnage rattaché au compte, sauf si le compte en a déjà `max`. */
  createForAccount(accountId: number, name: string, data: CharacterData, max: number): Promise<number | null>;
  /** Jeton de jeu pour un personnage du compte, valable tant que la session l'est. */
  issuePlayToken(sessionToken: string, accountId: number, characterId: number): Promise<string | null>;
}

export interface AccountApiOptions {
  store: AccountStore;
  /** Données d'un nouveau personnage (zone et point de départ du serveur). */
  starter: (job: BaseClass) => CharacterData;
  logger: Logger;
  /** Mode invité du serveur (tests) : annoncé dans `/api/config` pour que le client affiche l'ancien écran. */
  guests?: boolean;
  maxCharacters?: number;
  sessionDays?: number;
  /** Débit par adresse IP (requêtes par seconde, rafale). */
  rate?: { perSecond: number; burst: number };
  /** Blocage d'un compte après trop de mauvais mots de passe. */
  lockout?: { maxFailures: number; lockMs: number };
}

/** Un seul personnage par compte (choix de Gauthier, 16/12/2026). */
export const MAX_CHARACTERS_PER_ACCOUNT = 1;
const SESSION_DAYS = 30;
const MAX_BODY_BYTES = 8 * 1024;
/** Débit par adresse : 1 requête/s en moyenne, rafale de 30 (un parcours de connexion en fait 4 ou 5). */
const DEFAULT_RATE = { perSecond: 1, burst: 30 };
/** 5 mauvais mots de passe d'affilée : compte bloqué 15 minutes (choix de Gauthier, 17/12/2026). */
export const DEFAULT_LOCKOUT = { maxFailures: 5, lockMs: 15 * 60 * 1000 };

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class AccountApi {
  private readonly store: AccountStore;
  private readonly starter: (job: BaseClass) => CharacterData;
  private readonly logger: Logger;
  private readonly maxCharacters: number;
  private readonly guests: boolean;
  private readonly sessionMs: number;
  private readonly buckets = new Map<string, TokenBucket>();
  private readonly rate: { perSecond: number; burst: number };
  private readonly lockout: { maxFailures: number; lockMs: number };

  constructor(options: AccountApiOptions) {
    this.store = options.store;
    this.starter = options.starter;
    this.logger = options.logger;
    this.maxCharacters = options.maxCharacters ?? MAX_CHARACTERS_PER_ACCOUNT;
    this.guests = options.guests ?? false;
    this.rate = options.rate ?? DEFAULT_RATE;
    this.lockout = options.lockout ?? DEFAULT_LOCKOUT;
    this.sessionMs = (options.sessionDays ?? SESSION_DAYS) * 24 * 3600 * 1000;
  }

  /** Traite une requête `/api/...`. */
  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    try {
      if (!this.takeRate(req)) throw new HttpError(429, "rate_limited", "trop de requêtes, réessayer plus tard");
      const body = await this.route(req);
      this.json(res, 200, body);
    } catch (err) {
      if (err instanceof HttpError) {
        this.json(res, err.status, { error: err.code, message: err.message });
      } else {
        this.logger.error("API comptes : erreur inattendue", err);
        this.json(res, 500, { error: "internal", message: "erreur interne" });
      }
    }
  }

  private async route(req: IncomingMessage): Promise<unknown> {
    const path = new URL(req.url ?? "/", "http://localhost").pathname.replace(/\/+$/, "");
    const method = req.method ?? "GET";

    if (method === "GET" && path === "/api/config") {
      return { maxCharacters: this.maxCharacters, guests: this.guests };
    }
    if (method === "POST" && path === "/api/auth/login") return this.login(await readJson(req));
    if (method === "POST" && path === "/api/auth/logout") {
      const token = bearer(req);
      if (token) await this.store.deleteSession(token);
      return { ok: true };
    }

    const session = bearer(req);
    const accountId = session ? await this.store.findSession(session) : null;
    if (!session || accountId === null) throw new HttpError(401, "unauthorized", "session absente ou expirée");

    if (method === "GET" && path === "/api/characters") {
      return { username: await this.store.accountName(accountId), characters: await this.store.listCharacters(accountId) };
    }
    if (method === "POST" && path === "/api/auth/password") return this.changePassword(accountId, session, await readJson(req));
    if (method === "POST" && path === "/api/characters") return this.createCharacter(accountId, await readJson(req));
    const play = /^\/api\/characters\/(\d{1,15})\/token$/.exec(path);
    if (method === "POST" && play) {
      const token = await this.store.issuePlayToken(session, accountId, Number(play[1]));
      if (!token) throw new HttpError(404, "not_found", "personnage introuvable sur ce compte");
      return { token };
    }
    throw new HttpError(404, "not_found", "route inconnue");
  }

  private async login(body: Record<string, unknown>): Promise<unknown> {
    const username = normalizeUsername(body.username);
    const password = body.password;
    if (typeof password !== "string" || password.length === 0 || password.length > PASSWORD_MAX * 4) {
      throw new HttpError(400, "bad_request", "nom de compte et mot de passe attendus");
    }
    const record = username ? await this.store.findLogin(username) : null;
    if (!record) {
      // Même durée qu'une vraie vérification : le temps de réponse ne dit pas si le nom existe.
      await verifyDummy(password);
      throw new HttpError(401, "invalid_credentials", "nom de compte ou mot de passe incorrect");
    }
    if (record.lockedUntil && record.lockedUntil.getTime() > Date.now()) throw lockedError(record.lockedUntil);
    if (!(await verifyPassword(record.passwordHash, password))) {
      await this.store.recordLoginFailure(record.accountId, this.lockout.maxFailures, this.lockout.lockMs);
      this.logger.info(`connexion refusée pour le compte ${record.accountId} (mauvais mot de passe)`);
      throw new HttpError(401, "invalid_credentials", "nom de compte ou mot de passe incorrect");
    }
    await this.store.recordLoginSuccess(record.accountId);
    const expiresAt = new Date(Date.now() + this.sessionMs);
    const session = await this.store.createSession(record.accountId, expiresAt);

    this.logger.info(`connexion du compte ${record.accountId}`);
    return {
      session,
      expiresAt: expiresAt.toISOString(),
      username,
      characters: await this.store.listCharacters(record.accountId),
    };
  }

  private async changePassword(accountId: number, session: string, body: Record<string, unknown>): Promise<unknown> {
    const { current, next } = body;
    if (typeof current !== "string" || current.length > PASSWORD_MAX * 4) throw new HttpError(400, "bad_request", "mot de passe actuel attendu");
    const problem = passwordProblem(next);
    if (problem) throw new HttpError(400, "weak_password", problem);
    const hash = await this.store.passwordHashOf(accountId);
    // 403 et non 401 : la session reste valide, seul le mot de passe actuel est faux.
    if (!hash || !(await verifyPassword(hash, current))) throw new HttpError(403, "wrong_password", "mot de passe actuel incorrect");
    await this.store.setPassword(accountId, await hashPassword(next as string), session);
    this.logger.info(`mot de passe changé par le compte ${accountId}`);
    return { ok: true };
  }

  private async createCharacter(accountId: number, body: Record<string, unknown>): Promise<unknown> {
    const name = typeof body.name === "string" ? normalizeName(body.name) : null;
    if (name === null) throw new HttpError(400, "bad_name", "nom invalide");
    const job = body.job ?? "guardian";
    if (typeof job !== "string" || !(BASE_CLASSES as readonly string[]).includes(job)) {
      throw new HttpError(400, "bad_job", "classe de départ inconnue");
    }
    const id = await this.store.createForAccount(accountId, name, this.starter(job as BaseClass), this.maxCharacters);
    if (id === null) throw new HttpError(409, "account_full", `ce compte a déjà ${this.maxCharacters} personnage(s)`);
    return { id, characters: await this.store.listCharacters(accountId) };
  }

  private takeRate(req: IncomingMessage): boolean {
    // Derrière Caddy, l'adresse du joueur est dans X-Forwarded-For (dernière entrée ajoutée par Caddy).
    const forwarded = req.headers["x-forwarded-for"];
    const ip = (typeof forwarded === "string" ? forwarded.split(",").pop()?.trim() : undefined) || req.socket.remoteAddress || "?";
    let bucket = this.buckets.get(ip);
    if (!bucket) {
      if (this.buckets.size > 10_000) this.buckets.clear();
      bucket = new TokenBucket(this.rate.perSecond, this.rate.burst);
      this.buckets.set(ip, bucket);
    }
    return bucket.take();
  }

  private json(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
  }
}

function lockedError(until: Date): HttpError {
  const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000));
  return new HttpError(429, "account_locked", `trop d'essais : compte bloqué encore ${minutes} min`);
}

function bearer(req: IncomingMessage): string | null {
  const h = req.headers.authorization;
  if (typeof h !== "string" || !h.startsWith("Bearer ")) return null;
  const token = h.slice(7).trim();
  return token.length > 0 && token.length <= 128 ? token : null;
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "too_large", "requête trop volumineuse");
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  try {
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (data && typeof data === "object" && !Array.isArray(data)) return data as Record<string, unknown>;
  } catch {
    // traité ci-dessous
  }
  throw new HttpError(400, "bad_request", "JSON attendu");
}
