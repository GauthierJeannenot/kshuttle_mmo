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
  FORGE_ELEMENT_STONES,
  ATTRIBUTE_MIN,
  ATTRIBUTES,
  BUILD_ROLE,
  type AutoCombatConfig,
  type Build,
  type EquipSlot,
  type HuntProgress,
  type ItemInstance,
} from "../../shared/protocol.ts";
import {
  createItem,
  defaultAutoConfig,
  dropUnwearable,
  EQUIP_SLOTS,
  equipState,
  freshPreset,
  syncActivePreset,
  unspent,
  type BuildPreset,
  type CharacterData,
} from "./character.ts";
import { baseAttributes, unspentPoints, type Attributes } from "./combat/stats.ts";
import { ITEMS_BY_ID } from "./content/items.ts";
import type { EquipState } from "./equipment.ts";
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
  /**
   * Équipement : son état (`EquipState` : raffinage, affixes, âmes, éclats, forgeron). Une valeur sans
   * `refine` vient d'avant le contrat 2.9 (anciennes stats aléatoires) : l'objet repart neuf.
   */
  stats: EquipState | Record<string, number> | null;
  equipped_slot: string | null;
  position: number;
  /** Vrai : objet rangé dans le coffre. */
  in_storage: boolean;
  /** Vrai : objet porté par un build inactif seulement (garde-robe). */
  worn: boolean;
}

/** Lignes de la table `items` pour un personnage. */
export function itemsToRows(data: CharacterData): ItemRow[] {
  const state = (item: ItemInstance) => (item.kind === "equipment" ? equipState(item) : null);
  const rows: ItemRow[] = data.inventory.map((item, position) => ({
    uid: item.uid,
    def: item.def,
    rarity: item.rarity,
    quantity: item.quantity,
    stats: state(item),
    equipped_slot: null,
    position,
    in_storage: false,
    worn: false,
  }));
  data.storage.forEach((item, position) =>
    rows.push({ uid: item.uid, def: item.def, rarity: item.rarity, quantity: item.quantity, stats: state(item), equipped_slot: null, position, in_storage: true, worn: false }),
  );
  // Un objet porté à plusieurs emplacements (couvre-chef couvrant) : une seule ligne, au premier.
  const seen = new Set<string>();
  for (const slot of EQUIP_SLOTS) {
    const item = data.equipment[slot];
    if (!item || seen.has(item.uid)) continue;
    seen.add(item.uid);
    rows.push({ uid: item.uid, def: item.def, rarity: item.rarity, quantity: 1, stats: state(item), equipped_slot: slot, position: 0, in_storage: false, worn: false });
  }
  data.wardrobe.forEach((item, position) =>
    rows.push({ uid: item.uid, def: item.def, rarity: item.rarity, quantity: 1, stats: state(item), equipped_slot: null, position, in_storage: false, worn: true }),
  );
  return rows;
}

/** Anciens emplacements (contrat 2.8 et avant) → nouveaux. Les gants deviennent un accessoire. */
const LEGACY_SLOTS: Record<string, EquipSlot> = {
  head: "head_top",
  body: "armor",
  feet: "shoes",
  hands: "accessory_2",
  accessory: "accessory_1",
};

export function normalizeSlot(slot: string): EquipSlot | null {
  if ((EQUIP_SLOTS as readonly string[]).includes(slot)) return slot as EquipSlot;
  return LEGACY_SLOTS[slot] ?? null;
}

/** État d'équipement relu : valeurs mal formées ou d'avant le contrat 2.9 → objet neuf (`null`). */
export function parseEquipState(raw: unknown, slotsOfDef: number): EquipState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<EquipState>;
  if (!Number.isInteger(r.refine) || (r.refine as number) < 0 || (r.refine as number) > 10) return null;
  const affixes = Array.isArray(r.affixes)
    ? r.affixes.filter((a) => a && typeof a.stat === "string" && Number.isFinite(a.value) && typeof a.rarity === "string").slice(0, 3)
    : [];
  const souls = Array.isArray(r.souls)
    ? r.souls.slice(0, slotsOfDef).map((s) => (typeof s === "string" && ITEMS_BY_ID.get(s)?.kind === "soul" ? s : null))
    : [];
  const out: EquipState = { refine: r.refine as number, affixes, souls };
  if (Number.isInteger(r.stars) && (r.stars as number) > 0 && (r.stars as number) <= 3) out.stars = r.stars;
  if (typeof r.element === "string" && FORGE_ELEMENT_STONES[r.element]) out.element = r.element;
  if (typeof r.crafter === "string" && r.crafter) out.crafter = r.crafter;
  return out;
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
    let item: ItemInstance;
    if (def.kind === "equipment") {
      // Objets d'avant le contrat 2.9 (bonus aléatoires) : valeurs fixes du catalogue, sans emplacement.
      const state = parseEquipState(row.stats, def.slots) ?? undefined;
      item = createItem(def.id, { uid: row.uid, ...(state ? { state } : {}) });
    } else {
      item = createItem(def.id, { uid: row.uid, quantity: row.quantity });
    }
    if (row.in_storage) {
      storage.push(item);
    } else if (row.worn && def.kind === "equipment") {
      wardrobe.push(item);
    } else if (row.equipped_slot && def.kind === "equipment") {
      const wanted = normalizeSlot(row.equipped_slot);
      const slots = def.locations.map((l): EquipSlot => {
        if (l !== "accessory") return l;
        if (wanted === "accessory_2" && !equipment.accessory_2) return "accessory_2";
        return equipment.accessory_1 ? "accessory_2" : "accessory_1";
      });
      if (slots.some((s) => equipment[s])) inventory.push(item);
      else for (const s of slots) equipment[s] = item;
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
    for (const [key, uid] of Object.entries(p.equipment ?? {})) {
      const slot = normalizeSlot(key);
      if (slot && typeof uid === "string" && !equipment[slot]) equipment[slot] = uid;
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
  const data: CharacterData = {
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
  // Contrat 2.9 : ce que le build actif ne peut plus porter (build, type d'arme, niveau) va à l'inventaire,
  // sinon au coffre ; rien n'est perdu.
  dropUnwearable(data);
  return data;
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
