/**
 * Client de l'API des comptes du serveur (`/api/...`, voir server/src/accounts.ts).
 * La session de compte (jeton au porteur, 30 jours) est gardée dans le stockage local.
 */
import type { BaseClass, Job } from "../../../shared/protocol";
import type { KeyValueStore } from "../storage";

/** Règles du serveur (server/src/passwords.ts), rappelées ici pour guider la saisie. */
export const USERNAME_MAX = 20;
export const PASSWORD_MIN = 8;

export interface AccountConfig {
  maxCharacters: number;
  /** Serveur de test : jeu sans compte (ancien écran). */
  guests: boolean;
}

export interface CharacterSummary {
  id: number;
  name: string;
  level: number;
  job: Job;
  zone: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Adresse de l'API à partir de celle du WebSocket : wss://hote/ws -> https://hote/api. */
export function apiBaseFor(serverUrl: string): string {
  const u = new URL(serverUrl);
  u.protocol = u.protocol === "wss:" ? "https:" : "http:";
  return `${u.origin}/api`;
}

const sessionKey = (base: string) => `projet-mmo.account.${base}`;
/** Dernier nom de compte utilisé (pré-rempli à la connexion suivante, jamais le mot de passe). */
const usernameKey = (base: string) => `projet-mmo.account-name.${base}`;

export class AccountApi {
  constructor(
    readonly base: string,
    private readonly storage: KeyValueStore,
    private readonly fetchFn: typeof fetch = (...args) => fetch(...args),
  ) {}

  get session(): string | null {
    try {
      return this.storage.getItem(sessionKey(this.base));
    } catch {
      return null;
    }
  }

  private set session(value: string | null) {
    try {
      if (value) this.storage.setItem(sessionKey(this.base), value);
      else this.storage.removeItem(sessionKey(this.base));
    } catch {
      // Stockage indisponible : la session ne survivra pas au rechargement.
    }
  }

  /** Configuration du serveur, ou null s'il ne répond pas (serveur factice, serveur arrêté). */
  async config(): Promise<AccountConfig | null> {
    try {
      return await this.request<AccountConfig>("GET", "/config");
    } catch {
      return null;
    }
  }

  /** Dernier nom de compte connecté sur ce navigateur. */
  get username(): string | null {
    try {
      return this.storage.getItem(usernameKey(this.base));
    } catch {
      return null;
    }
  }

  private rememberUsername(value: string | null | undefined): void {
    if (!value) return;
    try {
      this.storage.setItem(usernameKey(this.base), value);
    } catch {
      // Stockage indisponible : le nom ne sera pas pré-rempli.
    }
  }

  async login(username: string, password: string): Promise<CharacterSummary[]> {
    const r = await this.request<{ session: string; username: string; characters: CharacterSummary[] }>("POST", "/auth/login", {
      username,
      password,
    });
    this.session = r.session;
    this.rememberUsername(r.username);
    return r.characters;
  }

  /** Change le mot de passe ; les autres sessions du compte sont fermées par le serveur. */
  async changePassword(current: string, next: string): Promise<void> {
    await this.authed("POST", "/auth/password", { current, next });
  }

  async logout(): Promise<void> {
    const session = this.session;
    this.session = null;
    if (session) await this.request("POST", "/auth/logout", undefined, session).catch(() => {});
  }

  /** Oublie la session sans prévenir le serveur (session refusée). */
  forget(): void {
    this.session = null;
  }

  async characters(): Promise<CharacterSummary[]> {
    const r = await this.authed<{ username?: string | null; characters: CharacterSummary[] }>("GET", "/characters");
    this.rememberUsername(r.username);
    return r.characters;
  }

  async createCharacter(name: string, job: BaseClass): Promise<CharacterSummary[]> {
    return (await this.authed<{ characters: CharacterSummary[] }>("POST", "/characters", { name, job })).characters;
  }

  /** Jeton de jeu du personnage, à envoyer dans `hello.token`. */
  async playToken(characterId: number): Promise<string> {
    return (await this.authed<{ token: string }>("POST", `/characters/${characterId}/token`)).token;
  }

  private async authed<T>(method: string, path: string, body?: unknown): Promise<T> {
    const session = this.session;
    if (!session) throw new ApiError(401, "unauthorized", "pas de session");
    try {
      return await this.request<T>(method, path, body, session);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) this.session = null;
      throw err;
    }
  }

  private async request<T>(method: string, path: string, body?: unknown, session?: string): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (session) headers.Authorization = `Bearer ${session}`;
    const res = await this.fetchFn(`${this.base}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (!res.ok) throw new ApiError(res.status, data.error ?? "http", data.message ?? `erreur ${res.status}`);
    return data as T;
  }
}
