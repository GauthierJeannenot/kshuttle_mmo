/**
 * Persistance des personnages : identité liée au jeton, progression, configuration
 * d'auto-combat, inventaire et équipement.
 *
 * Le jeton est un secret au porteur : seule son empreinte SHA-256 est stockée,
 * jamais le jeton lui-même.
 */

import { parseHomun } from "./homunculus.ts";
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import type { AccountStore, CharacterSummary, LoginRecord } from "./accounts.ts";
import {
  CURABLE_AILMENTS,
  ATTRIBUTE_MAX,
  FORGE_ELEMENT_STONES,
  ATTRIBUTE_MIN,
  ATTRIBUTES,
  AUTO_SKILL_SLOTS,
  BUILD_SLOTS,
  SUPPORT_SKILL_SLOTS,
  baseClassOf,
  isEvolution,
  JOBS,
  MAX_JOB_LEVEL,
  type AutoCombatConfig,
  type StatusAilment,
  type HuntArea,
  type Job,
  type SkillId,
  type EquipSlot,
  type HuntProgress,
  type ItemInstance,
  FLY_WING_AUTO,
} from "../../shared/protocol.ts";
import {
  createItem,
  defaultAutoConfig,
  dropUnwearable,
  EQUIP_SLOTS,
  equipState,
  freshPreset,
  inventorySlotsOf,
  isBuildSlot,
  normalizeBars,
  syncActivePreset,
  wornByInactive,
  unspent,
  type CharacterData,
  type StoredVending,
  type JobPreset,
  type JobProgress,
  type SkillAllocation,
} from "./character.ts";
import { baseAttributes, unspentPoints, type Attributes } from "./combat/stats.ts";
import { ITEMS_BY_ID } from "./content/items.ts";
import type { EquipState } from "./equipment.ts";
import { DEFAULT_JOB } from "./content/progression.ts";
import { REMOVED_SKILLS, SKILLS_BY_ID, spentPoints, treeOf, treePoints } from "./content/skills.ts";
import { migrate } from "./migrations.ts";
import { parseQuests } from "./quests.ts";
import { parseDaily } from "./daily.ts";
import type { ForgeRankingEntry } from "./forge-ranking.ts";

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
  /**
   * Sauvegarde plusieurs personnages d'un bloc (échange en échoppe, contrat 2.17) : tout ou rien,
   * pour qu'aucun objet ni aucune monnaie ne soit dupliqué ou perdu.
   */
  saveMany(list: Array<{ id: number; data: CharacterData }>): Promise<void>;
  /** Personnages dont l'échoppe était ouverte (à remettre en jeu, hors ligne, au démarrage). */
  loadVendors(): Promise<CharacterRecord[]>;
  close(): Promise<void>;
  /** Classement des forgerons sauvegardé (2.16) : meilleur d'abord, premier arrivé d'abord. Absent = vide. */
  forgeRanking?(): Promise<ForgeRankingEntry[]>;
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
  /** Vrai : objet rangé dans le chariot (2.16). */
  in_cart: boolean;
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
    in_cart: false,
    worn: false,
  }));
  data.storage.forEach((item, position) =>
    rows.push({ uid: item.uid, def: item.def, rarity: item.rarity, quantity: item.quantity, stats: state(item), equipped_slot: null, position, in_storage: true, in_cart: false, worn: false }),
  );
  data.cart.forEach((item, position) =>
    rows.push({ uid: item.uid, def: item.def, rarity: item.rarity, quantity: item.quantity, stats: state(item), equipped_slot: null, position, in_storage: false, in_cart: true, worn: false }),
  );
  // Un objet porté à plusieurs emplacements (couvre-chef couvrant) : une seule ligne, au premier.
  const seen = new Set<string>();
  for (const slot of EQUIP_SLOTS) {
    const item = data.equipment[slot];
    if (!item || seen.has(item.uid)) continue;
    seen.add(item.uid);
    rows.push({ uid: item.uid, def: item.def, rarity: item.rarity, quantity: 1, stats: state(item), equipped_slot: slot, position: 0, in_storage: false, in_cart: false, worn: false });
  }
  data.wardrobe.forEach((item, position) =>
    rows.push({ uid: item.uid, def: item.def, rarity: item.rarity, quantity: 1, stats: state(item), equipped_slot: null, position, in_storage: false, in_cart: false, worn: true }),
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
export function rowsToItems(rows: ItemRow[]): Pick<CharacterData, "inventory" | "equipment" | "storage" | "wardrobe" | "cart"> {
  const inventory: ItemInstance[] = [];
  const cart: ItemInstance[] = [];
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
    } else if (row.in_cart) {
      cart.push(item);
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
  return { inventory, equipment, storage, wardrobe, cart };
}

function isJob(v: unknown): v is Job {
  return typeof v === "string" && (JOBS as readonly string[]).includes(v);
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
    ...normalizeBars(parseSkillOrder(raw.skillOrder), parseSkillOrder(raw.supportOrder)),
    targets: raw.targets === "all" || Array.isArray(raw.targets) ? raw.targets : "all",
    potionBelowPct: raw.potionBelowPct === undefined ? def.potionBelowPct : raw.potionBelowPct,
    restBelowPct: raw.restBelowPct === undefined ? def.restBelowPct : raw.restBelowPct,
    hunt: parseHuntArea(raw.hunt),
    cureAilments: parseCureAilments(raw.cureAilments, def.cureAilments),
    bosses: raw.bosses === "focus" ? "focus" : def.bosses,
    ...(raw.buffPotions === true ? { buffPotions: true } : {}),
    ...(raw.retaliate === false ? { retaliate: false } : {}),
    ...(Number.isInteger(raw.flyWingAfterSec) && raw.flyWingAfterSec! >= FLY_WING_AUTO.min && raw.flyWingAfterSec! <= FLY_WING_AUTO.max
      ? { flyWingAfterSec: raw.flyWingAfterSec! }
      : {}),
    ...(raw.joinRifts === false ? { joinRifts: false } : {}),
  };
}

/** États soignés automatiquement : connus et soignables, sans doublon ; absent = la valeur par défaut. */
export function parseCureAilments(raw: unknown, def: StatusAilment[]): StatusAilment[] {
  if (!Array.isArray(raw)) return def;
  return CURABLE_AILMENTS.filter((a) => raw.includes(a));
}

/** Barre ou liste de soutien relue : compétences connues du contenu, sans doublon, de quoi remplir les deux au plus. */
export function parseSkillOrder(raw: unknown): SkillId[] {
  if (!Array.isArray(raw)) return [];
  const out: SkillId[] = [];
  for (const id of raw) {
    if (typeof id !== "string" || !SKILLS_BY_ID.has(id) || out.includes(id)) continue;
    out.push(id);
  }
  // L'attaque normale ne compte pas ; barre et liste de soutien sont ensuite rangées par `normalizeBars`.
  const max = AUTO_SKILL_SLOTS + SUPPORT_SKILL_SLOTS;
  const slots = out.filter((id) => id !== "attack");
  return slots.length > max ? out.filter((id) => id === "attack" || slots.indexOf(id) < max) : out;
}

/** Zone de chasse relue : absente ou mal formée → toute la zone. */
export function parseHuntArea(raw: unknown): HuntArea {
  const h = raw as Partial<{ mode: string; tiles: number }> | null;
  if (h && h.mode === "in_place") return { mode: "in_place" };
  if (h && h.mode === "radius" && Number.isInteger(h.tiles) && h.tiles! >= 1 && h.tiles! <= 30) return { mode: "radius", tiles: h.tiles! };
  return { mode: "zone" };
}

/** Niveaux et XP de métier relus : classes inconnues ou valeurs hors bornes ignorées. */
export function parseJobs(raw: unknown): Partial<Record<Job, JobProgress>> {
  const out: Partial<Record<Job, JobProgress>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [job, v] of Object.entries(raw as Record<string, unknown>)) {
    const p = v as Partial<JobProgress> | null;
    if (!isJob(job) || !p || !Number.isInteger(p.level) || !Number.isInteger(p.xp)) continue;
    out[job] = { level: Math.min(MAX_JOB_LEVEL, Math.max(1, p.level!)), xp: Math.max(0, p.xp!) };
  }
  return out;
}

/**
 * Compétences relues pour la classe `job` : un arbre dont une compétence n'en fait plus partie, dépasse son
 * niveau maximal ou coûte plus que les points de l'arbre repart vide (points rendus). Une compétence retirée du
 * jeu (`REMOVED_SKILLS`) est seulement oubliée.
 */
export function parseSkills(raw: unknown, job: Job, jobs: Partial<Record<Job, JobProgress>>): SkillAllocation {
  const src = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<"base" | "evolution", unknown>>;
  const tree = (name: "base" | "evolution", total: number): Record<SkillId, number> => {
    const levels = src[name];
    if (!levels || typeof levels !== "object") return {};
    const out: Record<SkillId, number> = {};
    for (const [id, lv] of Object.entries(levels as Record<string, unknown>)) {
      // Compétence retirée du jeu : seuls ses points sont rendus, le reste de l'arbre est gardé.
      if (REMOVED_SKILLS.has(id)) continue;
      const def = SKILLS_BY_ID.get(id);
      if (!def || treeOf(def, job) !== name || !Number.isInteger(lv) || (lv as number) < 1 || (lv as number) > def.maxLevel) return {};
      out[id] = lv as number;
    }
    return spentPoints(out) <= total ? out : {};
  };
  const evo = isEvolution(job);
  return {
    base: tree("base", treePoints(evo ? MAX_JOB_LEVEL : (jobs[job]?.level ?? 1))),
    evolution: evo ? tree("evolution", treePoints(jobs[job]?.level ?? 1)) : {},
  };
}

/**
 * Préréglages des `BUILD_SLOTS` builds relus de la base (2.20, tableau) ; un build absent ou mal formé
 * repart vierge.
 */
export function parsePresets(raw: unknown, level: number, job: Job, jobs: Partial<Record<Job, JobProgress>>): JobPreset[] {
  const src = (Array.isArray(raw) ? raw : []) as Array<Partial<JobPreset> | null>;
  const out: JobPreset[] = [];
  for (let i = 0; i < BUILD_SLOTS; i++) {
    const p = src[i];
    if (!p || typeof p !== "object") {
      out.push(freshPreset());
      continue;
    }
    const equipment: Partial<Record<EquipSlot, string>> = {};
    for (const [key, uid] of Object.entries(p.equipment ?? {})) {
      const slot = normalizeSlot(key);
      if (slot && typeof uid === "string" && !equipment[slot]) equipment[slot] = uid;
    }
    const preset = freshPreset(equipment);
    preset.attributes = parseAttributes(p.attributes, level);
    preset.skills = parseSkills(p.skills, job, jobs);
    Object.assign(
      preset,
      normalizeBars(parseSkillOrder(p.skillOrder), parseSkillOrder(p.supportOrder), (id) => usable(id, preset.skills)),
    );
    out.push(preset);
  }
  return out;
}

/** Compétence utilisable dans l'ordre d'auto-combat : l'attaque normale, ou apprise. */
function usable(id: SkillId, skills: SkillAllocation): boolean {
  return id === "attack" || (skills.base[id] ?? 0) > 0 || (skills.evolution[id] ?? 0) > 0;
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
  /** Classe du personnage. */
  build: string;
  /** Préréglages des builds (2.20 : tableau de `BUILD_SLOTS`). */
  presets: unknown;
  /** Build actif (2.20). */
  active_build: number;
  /** Niveaux de métier (`{ "<job>": { level, xp } }`) ; `{}` avant le contrat 2.11. */
  jobs: unknown;
  /** Compétences apprises de la classe active (`{ base, evolution }`). */
  skills: unknown;
  /** Attributs du build actif (`{ str, agi, … }`) ; avant le contrat 2.7, les anciens points répartis. */
  allocated: unknown;
  unspent_points: number;
  currency: string;
  hunt_currency: string;
  auto_enabled: boolean;
  auto_config: Partial<AutoCombatConfig> | null;
  hunts: Record<string, HuntProgress> | null;
  quests: unknown;
  /** Classement des forgerons (2.16). */
  forge_points: number;
  /** Échoppe ouverte (2.17), NULL = fermée. */
  vending: unknown;
  /** Homoncule (2.21), NULL = aucun. */
  homun?: unknown;
  /** Compteurs journaliers (2.25, migration 14), NULL = jour vide. */
  daily?: unknown;
}

const CHARACTER_COLUMNS =
  "id, name, zone, x, y, hp, level, xp, role, build, presets, active_build, jobs, skills, allocated, unspent_points, currency, hunt_currency, auto_enabled, auto_config, hunts, quests, forge_points, vending, homun, daily";

/** Relit une échoppe sauvegardée ; ne garde que les lignes dont l'objet est encore dans l'inventaire. */
export function parseVending(raw: unknown, inventory: readonly ItemInstance[]): StoredVending | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const v = raw as Partial<StoredVending>;
  if (typeof v.title !== "string" || !Array.isArray(v.entries)) return undefined;
  const entries = v.entries.filter(
    (e): e is StoredVending["entries"][number] =>
      !!e &&
      typeof e.uid === "string" &&
      Number.isSafeInteger(e.quantity) &&
      Number.isSafeInteger(e.price) &&
      e.quantity > 0 &&
      e.price > 0 &&
      inventory.some((i) => i.uid === e.uid && i.quantity >= e.quantity),
  );
  if (entries.length === 0) return undefined;
  const sales = Array.isArray(v.sales) ? v.sales.filter((s) => s && typeof s.buyer === "string" && typeof s.name === "string") : [];
  return { title: v.title, entries, sales, earned: Number.isSafeInteger(v.earned) ? v.earned! : 0 };
}

function rowToData(row: CharacterRow, itemRows: ItemRow[]): CharacterData {
  const items = rowsToItems(itemRows);
  const job: Job = isJob(row.build) ? row.build : DEFAULT_JOB;
  // 2.20 : une seule classe ; seuls sa classe de départ et elle-même gardent un niveau de métier.
  const jobs: Partial<Record<Job, JobProgress>> = {};
  for (const [j, progress] of Object.entries(parseJobs(row.jobs)) as Array<[Job, JobProgress]>) {
    if (j === job || j === baseClassOf(job)) jobs[j] = progress;
  }
  jobs[job] ??= { level: 1, xp: 0 };
  if (isEvolution(job)) jobs[baseClassOf(job)] = { level: MAX_JOB_LEVEL, xp: 0 };
  const presets = parsePresets(row.presets, row.level, job, jobs);
  const build = isBuildSlot(row.active_build) ? row.active_build : 0;
  const skills = parseSkills(row.skills, job, jobs);
  const autoConfig = parseAutoConfig(row.auto_config);
  Object.assign(autoConfig, normalizeBars(autoConfig.skillOrder, autoConfig.supportOrder, (id) => usable(id, skills)));
  const data: CharacterData = {
    zone: row.zone,
    pos: { x: row.x, y: row.y },
    hp: row.hp,
    level: row.level,
    xp: row.xp,
    job,
    jobs,
    build,
    presets,
    attributes: parseAttributes(row.allocated, row.level),
    skills,
    currency: Number(row.currency),
    huntCurrency: Number(row.hunt_currency),
    autoCombat: { enabled: row.auto_enabled, config: autoConfig },
    hunts: parseHunts(row.hunts),
    quests: parseQuests(row.quests),
    daily: parseDaily(row.daily),
    forgePoints: Math.max(0, Number(row.forge_points) || 0),
    ...items,
  };
  const vending = parseVending(row.vending, data.inventory);
  if (vending) data.vending = vending;
  const homun = parseHomun(row.homun);
  if (homun) data.homun = homun;
  // Contrat 2.9 : ce que le build actif ne peut plus porter (build, type d'arme, niveau) va à l'inventaire,
  // sinon au coffre ; rien n'est perdu.
  dropUnwearable(data);
  // Garde-robe : un objet que plus aucun build ne porte revient à l'inventaire,
  // sinon au coffre.
  const kept: typeof data.wardrobe = [];
  for (const item of data.wardrobe) {
    if (wornByInactive(data, item.uid).length > 0) kept.push(item);
    else if (data.inventory.length < inventorySlotsOf(data)) data.inventory.push(item);
    else data.storage.push(item);
  }
  data.wardrobe = kept;
  return data;
}

const PREFIXED_COLUMNS = CHARACTER_COLUMNS.split(", ").map((c) => `c.${c}`).join(", ");

/** Ligne de la liste des comptes (commande d'administration). */
export interface AccountOverview {
  username: string;
  createdAt: Date;
  lastLoginAt: Date | null;
  lockedUntil: Date | null;
  character: { name: string; level: number } | null;
}

export class PgCharacterStore implements CharacterStore, AccountStore {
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
    // Jeton de jeu d'un compte (session non expirée, personnage toujours au compte), ou jeton invité (tests).
    const res = await this.pool.query<CharacterRow>(
      `SELECT ${PREFIXED_COLUMNS} FROM character_tokens t
         JOIN account_sessions s ON s.token_hash = t.session_hash
         JOIN characters c ON c.id = t.character_id
       WHERE t.token_hash = $1 AND s.expires_at > now() AND c.account_id = s.account_id
       UNION ALL
       SELECT ${CHARACTER_COLUMNS} FROM characters WHERE token_hash = $1 AND account_id IS NULL
       LIMIT 1`,
      [hashToken(token)],
    );
    const row = res.rows[0];
    if (!row) return null;
    const items = await this.pool.query<ItemRow>(
      "SELECT uid, def, rarity, quantity, stats, equipped_slot, position, in_storage, in_cart, worn FROM items WHERE character_id = $1",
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

  // --- Comptes (voir accounts.ts) -------------------------------------------

  async createAccount(username: string, passwordHash: string): Promise<number | null> {
    const res = await this.pool.query<{ id: string }>(
      "INSERT INTO accounts (username, password_hash) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING RETURNING id",
      [username, passwordHash],
    );
    return res.rows[0] ? Number(res.rows[0].id) : null;
  }

  async findLogin(username: string): Promise<LoginRecord | null> {
    const res = await this.pool.query<{ id: string; password_hash: string; locked_until: Date | null }>(
      "SELECT id, password_hash, locked_until FROM accounts WHERE username = $1",
      [username],
    );
    const r = res.rows[0];
    return r ? { accountId: Number(r.id), passwordHash: r.password_hash, lockedUntil: r.locked_until } : null;
  }

  async recordLoginFailure(accountId: number, max: number, lockMs: number): Promise<void> {
    await this.pool.query(
      `UPDATE accounts SET
         locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + $3 * interval '1 millisecond' ELSE locked_until END,
         failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END
       WHERE id = $1`,
      [accountId, max, lockMs],
    );
  }

  async recordLoginSuccess(accountId: number): Promise<void> {
    await this.pool.query("UPDATE accounts SET failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = $1", [accountId]);
  }

  async accountName(accountId: number): Promise<string | null> {
    const res = await this.pool.query<{ username: string }>("SELECT username FROM accounts WHERE id = $1", [accountId]);
    return res.rows[0]?.username ?? null;
  }

  async passwordHashOf(accountId: number): Promise<string | null> {
    const res = await this.pool.query<{ password_hash: string }>("SELECT password_hash FROM accounts WHERE id = $1", [accountId]);
    return res.rows[0]?.password_hash ?? null;
  }

  async setPassword(accountId: number, passwordHash: string, keepSession: string | null): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE accounts SET password_hash = $2, password_changed_at = now(), failed_logins = 0, locked_until = NULL WHERE id = $1",
        [accountId, passwordHash],
      );
      // Les autres sessions (et leurs jetons de jeu, par cascade) sont fermées.
      await client.query("DELETE FROM account_sessions WHERE account_id = $1 AND token_hash IS DISTINCT FROM $2", [
        accountId,
        keepSession ? hashToken(keepSession) : null,
      ]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  // --- Administration des comptes (src/admin.ts) ------------------------------

  async findAccountId(username: string): Promise<number | null> {
    return (await this.findLogin(username))?.accountId ?? null;
  }

  async listAccounts(): Promise<AccountOverview[]> {
    const res = await this.pool.query<{
      username: string;
      created_at: Date;
      last_login_at: Date | null;
      locked_until: Date | null;
      character: string | null;
      level: number | null;
    }>(
      `SELECT a.username, a.created_at, a.last_login_at, a.locked_until, c.name AS character, c.level
         FROM accounts a LEFT JOIN characters c ON c.account_id = a.id
        ORDER BY a.username, c.id`,
    );
    return res.rows.map((r) => ({
      username: r.username,
      createdAt: r.created_at,
      lastLoginAt: r.last_login_at,
      lockedUntil: r.locked_until,
      character: r.character ? { name: r.character, level: r.level ?? 1 } : null,
    }));
  }

  /** Supprime le compte, ses sessions et son personnage (objets compris, par cascade). */
  async deleteAccount(username: string): Promise<boolean> {
    const res = await this.pool.query("DELETE FROM accounts WHERE username = $1", [username]);
    return (res.rowCount ?? 0) > 0;
  }

  async createSession(accountId: number, expiresAt: Date): Promise<string> {
    const token = generateToken();
    await this.pool.query("DELETE FROM account_sessions WHERE account_id = $1 AND expires_at <= now()", [accountId]);
    await this.pool.query("INSERT INTO account_sessions (token_hash, account_id, expires_at) VALUES ($1, $2, $3)", [
      hashToken(token),
      accountId,
      expiresAt,
    ]);
    return token;
  }

  async findSession(token: string): Promise<number | null> {
    const res = await this.pool.query<{ account_id: string }>(
      "SELECT account_id FROM account_sessions WHERE token_hash = $1 AND expires_at > now()",
      [hashToken(token)],
    );
    return res.rows[0] ? Number(res.rows[0].account_id) : null;
  }

  async deleteSession(token: string): Promise<void> {
    await this.pool.query("DELETE FROM account_sessions WHERE token_hash = $1", [hashToken(token)]);
  }

  async listCharacters(accountId: number): Promise<CharacterSummary[]> {
    const res = await this.pool.query<{ id: string; name: string; level: number; build: string; zone: string }>(
      "SELECT id, name, level, build, zone FROM characters WHERE account_id = $1 ORDER BY id",
      [accountId],
    );
    return res.rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      level: r.level,
      job: isJob(r.build) ? r.build : DEFAULT_JOB,
      zone: r.zone,
    }));
  }

  async createForAccount(accountId: number, name: string, data: CharacterData, max: number): Promise<number | null> {
    const client = await this.pool.connect();
    let id: number;
    try {
      await client.query("BEGIN");
      // Verrou sur le compte : deux créations simultanées ne dépassent pas la limite.
      await client.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [accountId]);
      const count = await client.query<{ n: string }>("SELECT count(*) AS n FROM characters WHERE account_id = $1", [accountId]);
      if (Number(count.rows[0]!.n) >= max) {
        await client.query("ROLLBACK");
        return null;
      }
      // token_hash : jeton invité inutilisé (le personnage se joue par les jetons de jeu du compte).
      const res = await client.query<{ id: string }>(
        "INSERT INTO characters (token_hash, name, zone, x, y, hp, account_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
        [hashToken(generateToken()), name, data.zone, data.pos.x, data.pos.y, data.hp, accountId],
      );
      id = Number(res.rows[0]!.id);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    await this.save(id, data);
    return id;
  }

  async issuePlayToken(sessionToken: string, accountId: number, characterId: number): Promise<string | null> {
    const owned = await this.pool.query("SELECT 1 FROM characters WHERE id = $1 AND account_id = $2", [characterId, accountId]);
    if (owned.rowCount === 0) return null;
    const token = generateToken();
    // Un seul jeton de jeu par personnage et par session : le précédent est remplacé.
    await this.pool.query("DELETE FROM character_tokens WHERE character_id = $1 AND session_hash = $2", [
      characterId,
      hashToken(sessionToken),
    ]);
    await this.pool.query("INSERT INTO character_tokens (token_hash, character_id, session_hash) VALUES ($1, $2, $3)", [
      hashToken(token),
      characterId,
      hashToken(sessionToken),
    ]);
    return token;
  }

  /** Sauvegarde complète en une transaction : ligne du personnage, puis tous ses objets. */
  async save(id: number, data: CharacterData): Promise<void> {
    await this.saveMany([{ id, data }]);
  }

  async saveMany(list: Array<{ id: number; data: CharacterData }>): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Tous les objets d'abord retirés : un objet qui change de propriétaire (échoppe) ne heurte pas sa clé.
      await client.query("DELETE FROM items WHERE character_id = ANY($1::bigint[])", [list.map((c) => c.id)]);
      for (const { id, data } of list) await this.writeCharacter(client, id, data);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async loadVendors(): Promise<CharacterRecord[]> {
    const res = await this.pool.query<CharacterRow>(`SELECT ${CHARACTER_COLUMNS} FROM characters WHERE vending IS NOT NULL`);
    const out: CharacterRecord[] = [];
    for (const row of res.rows) {
      const items = await this.pool.query<ItemRow>(
        "SELECT uid, def, rarity, quantity, stats, equipped_slot, position, in_storage, in_cart, worn FROM items WHERE character_id = $1",
        [row.id],
      );
      out.push({ id: Number(row.id), name: row.name, data: rowToData(row, items.rows) });
    }
    return out;
  }

  /** Écrit un personnage (ses objets déjà retirés), dans la transaction de `client`. */
  private async writeCharacter(client: pg.PoolClient, id: number, data: CharacterData): Promise<void> {
    syncActivePreset(data);
    await client.query(
      `UPDATE characters SET zone = $2, x = $3, y = $4, hp = $5, level = $6, xp = $7, role = $8,
         allocated = $9, unspent_points = $10, currency = $11, hunt_currency = $12,
         auto_enabled = $13, auto_config = $14, hunts = $15, quests = $16, build = $17, presets = $18,
         jobs = $19, skills = $20, forge_points = $21, vending = $22, active_build = $23, homun = $24, daily = $25, updated_at = now()
       WHERE id = $1`,
      [
        id,
        data.zone,
        data.pos.x,
        data.pos.y,
        Math.round(data.hp),
        data.level,
        data.xp,
        baseClassOf(data.job),
        JSON.stringify(data.attributes),
        unspent(data),
        data.currency,
        data.huntCurrency,
        data.autoCombat.enabled,
        JSON.stringify(data.autoCombat.config),
        JSON.stringify(data.hunts),
        JSON.stringify(data.quests),
        data.job,
        JSON.stringify(data.presets),
        JSON.stringify(data.jobs),
        JSON.stringify(data.skills),
        data.forgePoints,
        data.vending ? JSON.stringify(data.vending) : null,
        data.build,
        data.homun ? JSON.stringify(data.homun) : null,
        JSON.stringify(data.daily),
      ],
    );
    const rows = itemsToRows(data);
    if (rows.length > 0) {
      await client.query(
        `INSERT INTO items (uid, character_id, def, rarity, quantity, stats, equipped_slot, position, in_storage, in_cart, worn)
         SELECT x.uid, $1, x.def, x.rarity, x.quantity, x.stats, x.equipped_slot, x.position, x.in_storage, x.in_cart, x.worn
         FROM jsonb_to_recordset($2::jsonb)
           AS x(uid text, def text, rarity text, quantity int, stats jsonb, equipped_slot text, position int, in_storage boolean, in_cart boolean, worn boolean)`,
        [id, JSON.stringify(rows)],
      );
    }
  }

  async forgeRanking(): Promise<ForgeRankingEntry[]> {
    const res = await this.pool.query<{ name: string; forge_points: number }>(
      "SELECT name, forge_points FROM characters WHERE forge_points > 0 ORDER BY forge_points DESC, updated_at ASC, id ASC",
    );
    return res.rows.map((r: { name: string; forge_points: number }) => ({ name: r.name, points: Number(r.forge_points) }));
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
