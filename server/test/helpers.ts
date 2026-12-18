/**
 * Outils de test : stockage en mémoire et client WebSocket qui accumule les messages.
 */

import { WebSocket } from "ws";
import { baseClassOf, isEvolution, MAX_JOB_LEVEL, type ClientMessage, type Evolution, type Job, type ServerMessage, type Vec2 } from "../../shared/protocol.ts";
import { computeStats, createItem, newCharacterData, normalizeBars, STARTER_WEAPON, type CharacterData } from "../src/character.ts";
import { evolveForTest } from "./evolve-helper.ts";
import { SKILLS_BY_ID, treeOf } from "../src/content/skills.ts";
import type { AccountStore, CharacterSummary, LoginRecord } from "../src/accounts.ts";
import { generateToken, hashToken, type CharacterRecord, type CharacterStore } from "../src/persistence.ts";

/** Stockage en mémoire, réservé aux tests (le serveur réel exige PostgreSQL). */
export class MemoryCharacterStore implements CharacterStore, AccountStore {
  private nextId = 1;
  readonly rows = new Map<string, CharacterRecord>();
  saves = 0;

  async findByToken(token: string): Promise<CharacterRecord | null> {
    const play = this.playTokens.get(hashToken(token));
    if (play) {
      const account = this.sessions.get(play.session);
      const r = this.byId(play.characterId);
      return account && account.expiresAt > new Date() && r && this.owner.get(r.id) === account.accountId ? structuredClone(r) : null;
    }
    const r = this.rows.get(hashToken(token));
    return r && !this.owner.has(r.id) ? structuredClone(r) : null;
  }

  // --- Comptes ---------------------------------------------------------------
  private nextAccount = 1;
  readonly accounts = new Map<number, { username: string; passwordHash: string; failed: number; lockedUntil: Date | null }>();
  readonly sessions = new Map<string, { accountId: number; expiresAt: Date }>();
  readonly owner = new Map<number, number>();
  readonly playTokens = new Map<string, { characterId: number; session: string }>();

  async createAccount(username: string, passwordHash: string): Promise<number | null> {
    if ([...this.accounts.values()].some((a) => a.username === username)) return null;
    const id = this.nextAccount++;
    this.accounts.set(id, { username, passwordHash, failed: 0, lockedUntil: null });
    return id;
  }

  async findLogin(username: string): Promise<LoginRecord | null> {
    for (const [accountId, a] of this.accounts) {
      if (a.username === username) return { accountId, passwordHash: a.passwordHash, lockedUntil: a.lockedUntil };
    }
    return null;
  }

  async recordLoginFailure(accountId: number, max: number, lockMs: number): Promise<void> {
    const a = this.accounts.get(accountId)!;
    a.failed++;
    if (a.failed >= max) {
      a.failed = 0;
      a.lockedUntil = new Date(Date.now() + lockMs);
    }
  }

  async recordLoginSuccess(accountId: number): Promise<void> {
    const a = this.accounts.get(accountId)!;
    a.failed = 0;
    a.lockedUntil = null;
  }

  async accountName(accountId: number): Promise<string | null> {
    return this.accounts.get(accountId)?.username ?? null;
  }

  async passwordHashOf(accountId: number): Promise<string | null> {
    return this.accounts.get(accountId)?.passwordHash ?? null;
  }

  async setPassword(accountId: number, passwordHash: string, keepSession: string | null): Promise<void> {
    const a = this.accounts.get(accountId)!;
    Object.assign(a, { passwordHash, failed: 0, lockedUntil: null });
    const keep = keepSession ? hashToken(keepSession) : null;
    for (const [h, s] of this.sessions) {
      if (s.accountId === accountId && h !== keep) await this.deleteSessionHash(h);
    }
  }

  async createSession(accountId: number, expiresAt: Date): Promise<string> {
    const token = generateToken();
    this.sessions.set(hashToken(token), { accountId, expiresAt });
    return token;
  }

  async findSession(token: string): Promise<number | null> {
    const s = this.sessions.get(hashToken(token));
    return s && s.expiresAt > new Date() ? s.accountId : null;
  }

  async deleteSession(token: string): Promise<void> {
    await this.deleteSessionHash(hashToken(token));
  }

  private async deleteSessionHash(h: string): Promise<void> {
    this.sessions.delete(h);
    for (const [k, v] of this.playTokens) if (v.session === h) this.playTokens.delete(k);
  }

  async listCharacters(accountId: number): Promise<CharacterSummary[]> {
    return [...this.rows.values()]
      .filter((r) => this.owner.get(r.id) === accountId)
      .map((r) => ({ id: r.id, name: r.name, level: r.data.level, job: r.data.job, zone: r.data.zone }));
  }

  async createForAccount(accountId: number, name: string, data: CharacterData, max: number): Promise<number | null> {
    if ((await this.listCharacters(accountId)).length >= max) return null;
    const { record } = await this.create(name, data);
    this.owner.set(record.id, accountId);
    return record.id;
  }

  async issuePlayToken(sessionToken: string, accountId: number, characterId: number): Promise<string | null> {
    if (this.owner.get(characterId) !== accountId) return null;
    const token = generateToken();
    this.playTokens.set(hashToken(token), { characterId, session: hashToken(sessionToken) });
    return token;
  }

  async create(name: string, data: CharacterData): Promise<{ record: CharacterRecord; token: string }> {
    const token = generateToken();
    const record: CharacterRecord = { id: this.nextId++, name, data: structuredClone(data) };
    this.rows.set(hashToken(token), record);
    return { record: structuredClone(record), token };
  }

  async save(id: number, data: CharacterData): Promise<void> {
    this.saves++;
    for (const r of this.rows.values()) {
      if (r.id === id) r.data = structuredClone(data);
    }
  }

  /** Sauvegardes groupées (échanges en échoppe), dans l'ordre. */
  readonly groupSaves: number[][] = [];

  async saveMany(list: Array<{ id: number; data: CharacterData }>): Promise<void> {
    this.groupSaves.push(list.map((c) => c.id));
    for (const { id, data } of list) await this.save(id, data);
  }

  async loadVendors(): Promise<CharacterRecord[]> {
    return [...this.rows.values()].filter((r) => r.data.vending).map((r) => structuredClone(r));
  }

  byId(id: number): CharacterRecord | undefined {
    return [...this.rows.values()].find((r) => r.id === id);
  }

  async close(): Promise<void> {}
}

/** Client de test : conserve tous les messages reçus et permet d'en attendre un. */
export class TestClient {
  readonly received: ServerMessage[] = [];
  private waiters: Array<() => void> = [];
  closeCode: number | null = null;

  private constructor(readonly ws: WebSocket) {
    ws.on("message", (data) => {
      this.received.push(JSON.parse(data.toString()) as ServerMessage);
      this.notify();
    });
    ws.on("close", (code) => {
      this.closeCode = code;
      this.notify();
    });
  }

  static async connect(port: number): Promise<TestClient> {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    return new TestClient(ws);
  }

  send(msg: ClientMessage | Record<string, unknown>): void {
    this.ws.send(JSON.stringify(msg));
  }

  sendRaw(data: string): void {
    this.ws.send(data);
  }

  private notify(): void {
    const w = this.waiters;
    this.waiters = [];
    for (const f of w) f();
  }

  /** Attend un message reçu (y compris déjà reçu après `fromIndex`) qui satisfait le prédicat. */
  async waitFor<T extends ServerMessage>(
    pred: (m: ServerMessage) => m is T,
    { timeoutMs = 3000, fromIndex = 0 } = {},
  ): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = this.received.slice(fromIndex).find(pred);
      if (found) return found;
      if (this.closeCode !== null) throw new Error(`connexion fermée (${this.closeCode}) avant le message attendu`);
      const left = deadline - Date.now();
      if (left <= 0) throw new Error("délai dépassé en attendant un message");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  async waitClose(timeoutMs = 3000): Promise<number> {
    const deadline = Date.now() + timeoutMs;
    while (this.closeCode === null) {
      if (Date.now() > deadline) throw new Error("la connexion ne s'est pas fermée");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 50);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    return this.closeCode;
  }

  close(): void {
    this.ws.close();
  }
}

export const is =
  <K extends ServerMessage["t"]>(t: K) =>
  (m: ServerMessage): m is Extract<ServerMessage, { t: K }> =>
    m.t === t;

/**
 * Personnage de test d'une classe donnée, avec l'arme de départ de sa classe et des compétences apprises d'office.
 * Une évolution part de sa classe de départ au métier maximal.
 */
export function jobData(zone: string, pos: Vec2, job: Job, skills: Record<string, number> = {}): CharacterData {
  const data = newCharacterData(zone, pos, baseClassOf(job));
  if (isEvolution(job)) {
    data.jobs[baseClassOf(job)] = { level: MAX_JOB_LEVEL, xp: 0 };
    evolveForTest(data, job as Evolution);
  }
  for (const [skill, lv] of Object.entries(skills)) data.skills[treeOf(SKILLS_BY_ID.get(skill)!, job)!][skill] = lv;
  // Barre unique : les compétences apprises sont posées sur la barre (ou la liste de soutien).
  Object.assign(data.autoCombat.config, normalizeBars(Object.keys(skills), []));
  data.equipment.weapon = createItem(STARTER_WEAPON[baseClassOf(job)]);
  data.hp = computeStats(data).derived.maxHp;
  return data;
}
