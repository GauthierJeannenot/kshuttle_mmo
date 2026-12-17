/**
 * Comptes joueurs : connexion Google, sessions de compte et personnages rattachés.
 *
 * Tout passe par une petite API HTTP (`/api/...`) servie sur le même port que le WebSocket ;
 * le contrat WebSocket (`shared/protocol.ts`) ne change pas. Le client obtient, pour le personnage
 * choisi, un jeton de jeu qu'il envoie tel quel dans `hello.token`.
 *
 * Parcours :
 * 1. `GET /api/config` : identifiant client Google (public), nombre maximal de personnages, mode invité.
 * 2. `POST /api/auth/google` `{ credential }` : le serveur vérifie le jeton d'identité signé par
 *    Google, trouve ou crée le compte et renvoie un jeton de session (30 jours) avec la liste des
 *    personnages du compte (un seul personnage par compte aujourd'hui).
 * 3. `GET /api/characters`, `POST /api/characters` `{ name, job }`, `POST /api/characters/:id/token` :
 *    liste, création, jeton de jeu d'un personnage du compte.
 * 4. `POST /api/auth/logout` : ferme la session (et invalide ses jetons de jeu).
 *
 * Authentification : en-tête `Authorization: Bearer <session>`. Pas de cookie, donc pas de CSRF ;
 * le CORS est ouvert pour le développement (client Vite sur un autre port).
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { BASE_CLASSES, type BaseClass, type Job } from "../../shared/protocol.ts";
import type { CharacterData } from "./character.ts";
import type { Logger } from "./gateway.ts";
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

/** Identité vérifiée auprès d'un fournisseur (Google aujourd'hui). */
export interface VerifiedIdentity {
  provider: "google";
  /** Identifiant stable et unique chez le fournisseur (`sub`). */
  subject: string;
  email: string | null;
}

/** Stockage des comptes : PostgreSQL en vrai (`PgCharacterStore`), en mémoire dans les tests. */
export interface AccountStore {
  /** Trouve le compte lié à cette identité, ou le crée. Met à jour la date de dernière connexion. */
  accountForIdentity(identity: VerifiedIdentity): Promise<number>;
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

export type VerifyCredential = (credential: string) => Promise<VerifiedIdentity | null>;

/** Vérifie un jeton d'identité Google (JWT signé, émetteur Google, audience = notre identifiant client). */
export function googleVerifier(clientId: string): VerifyCredential {
  const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
  return async (credential) => {
    try {
      const { payload } = await jwtVerify(credential, jwks, {
        issuer: ["https://accounts.google.com", "accounts.google.com"],
        audience: clientId,
      });
      if (typeof payload.sub !== "string" || payload.sub.length === 0) return null;
      const email = typeof payload.email === "string" && payload.email_verified === true ? payload.email : null;
      return { provider: "google", subject: payload.sub, email };
    } catch {
      return null;
    }
  };
}

export interface AccountApiOptions {
  store: AccountStore;
  /** Identifiant client OAuth Google (public). Sans lui, la connexion Google est désactivée. */
  googleClientId: string | null;
  /** Vérification du jeton Google ; par défaut, `googleVerifier(googleClientId)`. Remplacée dans les tests. */
  verify?: VerifyCredential;
  /** Données d'un nouveau personnage (zone et point de départ du serveur). */
  starter: (job: BaseClass) => CharacterData;
  logger: Logger;
  /** Mode invité du serveur (tests) : annoncé dans `/api/config` pour que le client affiche l'ancien écran. */
  guests?: boolean;
  maxCharacters?: number;
  sessionDays?: number;
  /** Débit par adresse IP (requêtes par seconde, rafale). */
  rate?: { perSecond: number; burst: number };
}

/** Un seul personnage par compte (choix de Gauthier, 16/12/2026). */
export const MAX_CHARACTERS_PER_ACCOUNT = 1;
const SESSION_DAYS = 30;
const MAX_BODY_BYTES = 8 * 1024;
/** Débit par adresse : 1 requête/s en moyenne, rafale de 30 (un parcours de connexion en fait 4 ou 5). */
const DEFAULT_RATE = { perSecond: 1, burst: 30 };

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
  private readonly googleClientId: string | null;
  private readonly verify: VerifyCredential | null;
  private readonly starter: (job: BaseClass) => CharacterData;
  private readonly logger: Logger;
  private readonly maxCharacters: number;
  private readonly guests: boolean;
  private readonly sessionMs: number;
  private readonly buckets = new Map<string, TokenBucket>();
  private readonly rate: { perSecond: number; burst: number };

  constructor(options: AccountApiOptions) {
    this.store = options.store;
    this.googleClientId = options.googleClientId || null;
    this.verify = options.verify ?? (this.googleClientId ? googleVerifier(this.googleClientId) : null);
    this.starter = options.starter;
    this.logger = options.logger;
    this.maxCharacters = options.maxCharacters ?? MAX_CHARACTERS_PER_ACCOUNT;
    this.guests = options.guests ?? false;
    this.rate = options.rate ?? DEFAULT_RATE;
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
      return { googleClientId: this.verify ? this.googleClientId : null, maxCharacters: this.maxCharacters, guests: this.guests };
    }
    if (method === "POST" && path === "/api/auth/google") return this.loginGoogle(await readJson(req));
    if (method === "POST" && path === "/api/auth/logout") {
      const token = bearer(req);
      if (token) await this.store.deleteSession(token);
      return { ok: true };
    }

    const session = bearer(req);
    const accountId = session ? await this.store.findSession(session) : null;
    if (!session || accountId === null) throw new HttpError(401, "unauthorized", "session absente ou expirée");

    if (method === "GET" && path === "/api/characters") {
      return { characters: await this.store.listCharacters(accountId) };
    }
    if (method === "POST" && path === "/api/characters") return this.createCharacter(accountId, await readJson(req));
    const play = /^\/api\/characters\/(\d{1,15})\/token$/.exec(path);
    if (method === "POST" && play) {
      const token = await this.store.issuePlayToken(session, accountId, Number(play[1]));
      if (!token) throw new HttpError(404, "not_found", "personnage introuvable sur ce compte");
      return { token };
    }
    throw new HttpError(404, "not_found", "route inconnue");
  }

  private async loginGoogle(body: Record<string, unknown>): Promise<unknown> {
    if (!this.verify) throw new HttpError(503, "google_disabled", "connexion Google non configurée sur ce serveur");
    const credential = body.credential;
    if (typeof credential !== "string" || credential.length === 0 || credential.length > 4096) {
      throw new HttpError(400, "bad_request", "credential attendu");
    }
    const identity = await this.verify(credential);
    if (!identity) throw new HttpError(401, "invalid_credential", "jeton Google refusé");
    const accountId = await this.store.accountForIdentity(identity);
    const expiresAt = new Date(Date.now() + this.sessionMs);
    const session = await this.store.createSession(accountId, expiresAt);

    this.logger.info(`connexion Google du compte ${accountId}`);
    return {
      session,
      expiresAt: expiresAt.toISOString(),
      email: identity.email,
      characters: await this.store.listCharacters(accountId),
    };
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
