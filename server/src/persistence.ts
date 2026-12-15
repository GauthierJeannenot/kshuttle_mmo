/**
 * Persistance minimale des personnages (nom, zone, position, PV), liée au jeton.
 *
 * Le jeton est un secret au porteur : seule son empreinte SHA-256 est stockée,
 * jamais le jeton lui-même.
 */

import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import type { Vec2 } from "../../shared/protocol.ts";

export interface CharacterRecord {
  id: number;
  name: string;
  zone: string;
  pos: Vec2;
  hp: number;
}

export interface CharacterState {
  zone: string;
  pos: Vec2;
  hp: number;
}

/** Interface de stockage : PostgreSQL en vrai, une implémentation en mémoire dans les tests. */
export interface CharacterStore {
  findByToken(token: string): Promise<CharacterRecord | null>;
  /** Crée un personnage et renvoie son enregistrement et son jeton (à transmettre au client). */
  create(name: string, state: CharacterState): Promise<{ record: CharacterRecord; token: string }>;
  save(id: number, state: CharacterState): Promise<void>;
  close(): Promise<void>;
}

export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS characters (
  id          BIGSERIAL PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  zone        TEXT NOT NULL,
  x           DOUBLE PRECISION NOT NULL,
  y           DOUBLE PRECISION NOT NULL,
  hp          INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

interface CharacterRow {
  id: string;
  name: string;
  zone: string;
  x: number;
  y: number;
  hp: number;
}

function rowToRecord(row: CharacterRow): CharacterRecord {
  return { id: Number(row.id), name: row.name, zone: row.zone, pos: { x: row.x, y: row.y }, hp: row.hp };
}

export class PgCharacterStore implements CharacterStore {
  private readonly pool: pg.Pool;

  private constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 5 });
  }

  /** Se connecte et crée le schéma s'il n'existe pas. Échoue si la base est injoignable. */
  static async connect(connectionString: string): Promise<PgCharacterStore> {
    const store = new PgCharacterStore(connectionString);
    try {
      await store.pool.query(SCHEMA);
    } catch (err) {
      await store.pool.end().catch(() => {});
      throw err;
    }
    return store;
  }

  async findByToken(token: string): Promise<CharacterRecord | null> {
    const res = await this.pool.query<CharacterRow>(
      "SELECT id, name, zone, x, y, hp FROM characters WHERE token_hash = $1",
      [hashToken(token)],
    );
    const row = res.rows[0];
    return row ? rowToRecord(row) : null;
  }

  async create(name: string, state: CharacterState): Promise<{ record: CharacterRecord; token: string }> {
    const token = generateToken();
    const res = await this.pool.query<CharacterRow>(
      `INSERT INTO characters (token_hash, name, zone, x, y, hp)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, zone, x, y, hp`,
      [hashToken(token), name, state.zone, state.pos.x, state.pos.y, state.hp],
    );
    return { record: rowToRecord(res.rows[0]!), token };
  }

  async save(id: number, state: CharacterState): Promise<void> {
    await this.pool.query(
      "UPDATE characters SET zone = $2, x = $3, y = $4, hp = $5, updated_at = now() WHERE id = $1",
      [id, state.zone, state.pos.x, state.pos.y, state.hp],
    );
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
