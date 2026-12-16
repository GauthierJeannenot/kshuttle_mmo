/**
 * Persistance des personnages : identité liée au jeton, progression, configuration
 * d'auto-combat, inventaire et équipement.
 *
 * Le jeton est un secret au porteur : seule son empreinte SHA-256 est stockée,
 * jamais le jeton lui-même.
 */

import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import {
  ATTRIBUTE_MAX,
  ATTRIBUTE_MIN,
  ATTRIBUTES,
  BUILD_ROLE,
  type AutoCombatConfig,
  type Build,
  type EquipSlot,
  type HuntProgress,
  type ItemInstance,
  type Rarity,
} from "../../shared/protocol.ts";
import { defaultAutoConfig, EQUIP_SLOTS, freshPreset, syncActivePreset, unspent, type BuildPreset, type CharacterData } from "./character.ts";
import { baseAttributes, unspentPoints, type Attributes } from "./combat/stats.ts";
import { consumableDescription, convertLegacyStats, ITEMS_BY_ID } from "./content/items.ts";
import { BUILDS, DEFAULT_BUILD } from "./content/progression.ts";
import { migrate } from "./migrations.ts";
import { parseQuests } from "./quests.ts";

export interface CharacterRecord {
  id: number;
  name: string;
  data: CharacterData;
}

/** Interface de stockage : PostgreSQL en vrai, une implémentation en mémoire dans les tests. */
export interface CharacterStore {
  findByToken(token: string): Promise<CharacterRecord | null>;
  /** Crée un personnage et renvoie son enregistrement et son jeton (à transmettre au client). */
  create(name: string, data: CharacterData): Promise<{ record: CharacterRecord; token: string }>;
  save(id: number, data: CharacterData): Promise<void>;
  close(): Promise<void>;
}

export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// ---------------------------------------------------------------------------
// Conversion objets <-> lignes (testée sans base)
// ---------------------------------------------------------------------------

export interface ItemRow {
  uid: string;
  def: string;
  rarity: string;
  quantity: number;
  stats: Record<string, number> | null;
  equipped_slot: string | null;
  position: number;
  /** Vrai : objet rangé dans le coffre. */
  in_storage: boolean;
  /** Vrai : objet porté par un build inactif seulement (garde-robe). */
  worn: boolean;
}

/** Lignes de la table `items` pour un personnage. */
export function itemsToRows(data: CharacterData): ItemRow[] {
  const rows: ItemRow[] = data.inventory.map((item, position) => ({
    uid: item.uid,
    def: item.def,
    rarity: item.rarity,
    quantity: item.quantity,
    stats: item.stats ?? null,
    equipped_slot: null,
    position,
    in_storage: false,
    worn: false,
  }));
  data.storage.forEach((item, position) =>
    rows.push({ uid: item.uid, def: item.def, rarity: item.rarity, quantity: item.quantity, stats: item.stats ?? null, equipped_slot: null, position, in_storage: true, worn: false }),
  );
  for (const slot of EQUIP_SLOTS) {
    const item = data.equipment[slot];
    if (!item) continue;
    rows.push({ uid: item.uid, def: item.def, rarity: item.rarity, quantity: 1, stats: item.stats ?? null, equipped_slot: slot, position: 0, in_storage: false, worn: false });
  }
  data.wardrobe.forEach((item, position) =>
    rows.push({ uid: item.uid, def: item.def, rarity: item.rarity, quantity: 1, stats: item.stats ?? null, equipped_slot: null, position, in_storage: false, worn: true }),
  );
  return rows;
}

/**
 * Reconstruit inventaire et équipement. Nom, sorte et emplacement viennent de la définition
 * actuelle ; un objet dont la définition a disparu du contenu est ignoré.
 */
export function rowsToItems(rows: ItemRow[]): Pick<CharacterData, "inventory" | "equipment" | "storage" | "wardrobe"> {
  const inventory: ItemInstance[] = [];
  const wardrobe: ItemInstance[] = [];
  const storage: ItemInstance[] = [];
  const equipment: Partial<Record<EquipSlot, ItemInstance>> = {};
  for (const row of [...rows].sort((a, b) => a.position - b.position)) {
    const def = ITEMS_BY_ID.get(row.def);
    if (!def) continue;
    const item: ItemInstance = {
      uid: row.uid,
      def: def.id,
      name: def.name,
      kind: def.kind,
      rarity: row.rarity as Rarity,
      quantity: row.quantity,
    };
    if (def.kind === "equipment") {
      item.slot = def.slot;
      // Stats d'avant le contrat 2.7 (attack, defense, power, heal) : converties au chargement.
      item.stats = row.stats ? convertLegacyStats(row.stats, def.slot === "weapon") : { ...def.base };
    }
    if (def.kind === "consumable") item.description = consumableDescription(def);
    if (row.in_storage) {
      storage.push(item);
    } else if (row.worn && def.kind === "equipment") {
      wardrobe.push(item);
    } else if (row.equipped_slot && def.kind === "equipment" && row.equipped_slot === def.slot) {
      equipment[def.slot] = item;
    } else {
      inventory.push(item);
    }
  }
  return { inventory, equipment, storage, wardrobe };
}

function isBuild(v: unknown): v is Build {
  return typeof v === "string" && (BUILDS as readonly string[]).includes(v);
}

/**
 * Attributs relus de la base : chacun entier de 1 à 99. Une répartition d'avant le contrat 2.7
 * (anciennes stats) ou qui coûterait plus que les points du niveau repart de 1 partout (points rendus).
 */
export function parseAttributes(raw: unknown, level: number): Attributes {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = baseAttributes();
  for (const a of ATTRIBUTES) {
    const v = src[a];
    if (!Number.isInteger(v) || (v as number) < ATTRIBUTE_MIN || (v as number) > ATTRIBUTE_MAX) return baseAttributes();
    out[a] = v as number;
  }
  return unspentPoints(level, out) >= 0 ? out : baseAttributes();
}

/** Configuration d'auto-combat relue : champs ajoutés depuis complétés par défaut. */
export function parseAutoConfig(raw: Partial<AutoCombatConfig> | null): AutoCombatConfig {
  const def = defaultAutoConfig();
  if (!raw || typeof raw !== "object") return def;
  return {
    skillOrder: Array.isArray(raw.skillOrder) ? raw.skillOrder.filter((id): id is string => typeof id === "string") : [],
    targets: raw.targets === "all" || Array.isArray(raw.targets) ? raw.targets : "all",
    potionBelowPct: raw.potionBelowPct === undefined ? def.potionBelowPct : raw.potionBelowPct,
    restBelowPct: raw.restBelowPct === undefined ? def.restBelowPct : raw.restBelowPct,
  };
}

/**
 * Préréglages relus de la base. Un build absent (personnage d'avant les builds, ou build ajouté)
 * reçoit tous ses points à répartir et l'équipement `defaultEquipment` (celui du build actif).
 */
export function parsePresets(raw: unknown, level: number, defaultEquipment: Partial<Record<EquipSlot, string>>): Record<Build, BuildPreset> {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, Partial<BuildPreset> | null>;
  const out = {} as Record<Build, BuildPreset>;
  for (const b of BUILDS) {
    const p = src[b];
    if (!p || typeof p !== "object") {
      out[b] = freshPreset(defaultEquipment);
      continue;
    }
    const equipment: Partial<Record<EquipSlot, string>> = {};
    for (const slot of EQUIP_SLOTS) {
      const uid = p.equipment?.[slot];
      if (typeof uid === "string") equipment[slot] = uid;
    }
    out[b] = {
      attributes: parseAttributes(p.attributes, level),
      skillOrder: Array.isArray(p.skillOrder) ? p.skillOrder.filter((id): id is string => typeof id === "string") : [],
      equipment,
    };
  }
  return out;
}

/** Progression de chasse relue de la base : entrées mal formées ignorées. */
export function parseHunts(raw: Record<string, unknown> | null): Record<string, HuntProgress> {
  const out: Record<string, HuntProgress> = {};
  for (const [type, v] of Object.entries(raw ?? {})) {
    const p = v as Partial<HuntProgress> | null;
    if (!p || !Number.isInteger(p.kills) || !Number.isInteger(p.cycles)) continue;
    out[type] = { kills: Math.max(0, p.kills!), cycles: Math.max(0, p.cycles!) };
  }
  return out;
}

// ---------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------

interface CharacterRow {
  id: string;
  name: string;
  zone: string;
  x: number;
  y: number;
  hp: number;
  level: number;
  xp: number;
  role: string;
  build: string;
  presets: unknown;
  /** Attributs du build actif (`{ str, agi, … }`) ; avant le contrat 2.7, les anciens points répartis. */
  allocated: unknown;
  unspent_points: number;
  currency: string;
  hunt_currency: string;
  auto_enabled: boolean;
  auto_config: Partial<AutoCombatConfig> | null;
  hunts: Record<string, HuntProgress> | null;
  quests: unknown;
}

const CHARACTER_COLUMNS =
  "id, name, zone, x, y, hp, level, xp, role, build, presets, allocated, unspent_points, currency, hunt_currency, auto_enabled, auto_config, hunts, quests";

function rowToData(row: CharacterRow, itemRows: ItemRow[]): CharacterData {
  const items = rowsToItems(itemRows);
  const activeEquipment: Partial<Record<EquipSlot, string>> = {};
  for (const slot of EQUIP_SLOTS) {
    const item = items.equipment[slot];
    if (item) activeEquipment[slot] = item.uid;
  }
  const build = isBuild(row.build) ? row.build : DEFAULT_BUILD;
  return {
    zone: row.zone,
    pos: { x: row.x, y: row.y },
    hp: row.hp,
    level: row.level,
    xp: row.xp,
    build,
    presets: parsePresets(row.presets, row.level, activeEquipment),
    attributes: parseAttributes(row.allocated, row.level),
    currency: Number(row.currency),
    huntCurrency: Number(row.hunt_currency),
    autoCombat: { enabled: row.auto_enabled, config: parseAutoConfig(row.auto_config) },
    hunts: parseHunts(row.hunts),
    quests: parseQuests(row.quests),
    ...items,
  };
}

export class PgCharacterStore implements CharacterStore {
  private readonly pool: pg.Pool;

  private constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 5 });
  }

  /** Se connecte et applique les migrations. Échoue si la base est injoignable. */
  static async connect(connectionString: string): Promise<PgCharacterStore> {
    const store = new PgCharacterStore(connectionString);
    try {
      await migrate(store.pool);
    } catch (err) {
      await store.pool.end().catch(() => {});
      throw err;
    }
    return store;
  }

  async findByToken(token: string): Promise<CharacterRecord | null> {
    const res = await this.pool.query<CharacterRow>(`SELECT ${CHARACTER_COLUMNS} FROM characters WHERE token_hash = $1`, [
      hashToken(token),
    ]);
    const row = res.rows[0];
    if (!row) return null;
    const items = await this.pool.query<ItemRow>(
      "SELECT uid, def, rarity, quantity, stats, equipped_slot, position, in_storage, worn FROM items WHERE character_id = $1",
      [row.id],
    );
    return { id: Number(row.id), name: row.name, data: rowToData(row, items.rows) };
  }

  async create(name: string, data: CharacterData): Promise<{ record: CharacterRecord; token: string }> {
    const token = generateToken();
    const res = await this.pool.query<{ id: string }>(
      "INSERT INTO characters (token_hash, name, zone, x, y, hp) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [hashToken(token), name, data.zone, data.pos.x, data.pos.y, data.hp],
    );
    const id = Number(res.rows[0]!.id);
    await this.save(id, data);
    return { record: { id, name, data: structuredClone(data) }, token };
  }

  /** Sauvegarde complète en une transaction : ligne du personnage, puis tous ses objets. */
  async save(id: number, data: CharacterData): Promise<void> {
    syncActivePreset(data);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE characters SET zone = $2, x = $3, y = $4, hp = $5, level = $6, xp = $7, role = $8,
           allocated = $9, unspent_points = $10, currency = $11, hunt_currency = $12,
           auto_enabled = $13, auto_config = $14, hunts = $15, quests = $16, build = $17, presets = $18, updated_at = now()
         WHERE id = $1`,
        [
          id,
          data.zone,
          data.pos.x,
          data.pos.y,
          Math.round(data.hp),
          data.level,
          data.xp,
          BUILD_ROLE[data.build],
          JSON.stringify(data.attributes),
          unspent(data),
          data.currency,
          data.huntCurrency,
          data.autoCombat.enabled,
          JSON.stringify(data.autoCombat.config),
          JSON.stringify(data.hunts),
          JSON.stringify(data.quests),
          data.build,
          JSON.stringify(data.presets),
        ],
      );
      await client.query("DELETE FROM items WHERE character_id = $1", [id]);
      const rows = itemsToRows(data);
      if (rows.length > 0) {
        await client.query(
          `INSERT INTO items (uid, character_id, def, rarity, quantity, stats, equipped_slot, position, in_storage, worn)
           SELECT x.uid, $1, x.def, x.rarity, x.quantity, x.stats, x.equipped_slot, x.position, x.in_storage, x.worn
           FROM jsonb_to_recordset($2::jsonb)
             AS x(uid text, def text, rarity text, quantity int, stats jsonb, equipped_slot text, position int, in_storage boolean, worn boolean)`,
          [id, JSON.stringify(rows)],
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
