/**
 * Outils de test : stockage en mémoire et client WebSocket qui accumule les messages.
 */

import { WebSocket } from "ws";
import { baseClassOf, isEvolution, MAX_JOB_LEVEL, type ClientMessage, type Evolution, type Job, type ServerMessage, type Vec2 } from "../../shared/protocol.ts";
import { computeStats, createItem, evolve, newCharacterData, normalizeBars, STARTER_WEAPON, type CharacterData } from "../src/character.ts";
import { SKILLS_BY_ID, treeOf } from "../src/content/skills.ts";
import { generateToken, hashToken, type CharacterRecord, type CharacterStore } from "../src/persistence.ts";

/** Stockage en mémoire, réservé aux tests (le serveur réel exige PostgreSQL). */
export class MemoryCharacterStore implements CharacterStore {
  private nextId = 1;
  readonly rows = new Map<string, CharacterRecord>();
  saves = 0;

  async findByToken(token: string): Promise<CharacterRecord | null> {
    const r = this.rows.get(hashToken(token));
    return r ? structuredClone(r) : null;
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
    evolve(data, job as Evolution);
  }
  for (const [skill, lv] of Object.entries(skills)) data.skills[treeOf(SKILLS_BY_ID.get(skill)!, job)!][skill] = lv;
  // Barre unique : les compétences apprises sont posées sur la barre (ou la liste de soutien).
  Object.assign(data.autoCombat.config, normalizeBars(Object.keys(skills), []));
  data.equipment.weapon = createItem(STARTER_WEAPON[baseClassOf(job)]);
  data.hp = computeStats(data).derived.maxHp;
  return data;
}
