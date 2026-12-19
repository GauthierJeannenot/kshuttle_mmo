/**
 * Validation stricte des messages entrants.
 *
 * Tout message qui ne correspond pas exactement à une variante de `ClientMessage`
 * (type inconnu, champ manquant, champ en trop, mauvais type, valeur hors bornes)
 * est rejeté. Le serveur répond alors `error` / `bad_message`, sans fermer la connexion.
 *
 * Ce module ne vérifie que la forme. Le sens (compétence débloquée, cible à portée,
 * objet possédé...) est vérifié par la simulation, qui répond `rejected`.
 */

import {
  ATTRIBUTE_MAX,
  ATTRIBUTE_MIN,
  ATTRIBUTES,
  AUTO_SKILL_SLOTS,
  CURABLE_AILMENTS,
  SUPPORT_SKILL_SLOTS,
  BASE_CLASSES,
  ELEMENTS,
  HOMUN_SPECIES,
  type HomunSpecies,
  EVOLUTIONS,
  JOBS,
  BUILD_SLOTS,
  LIMITS,
  VENDING,
  type Attribute,
  type AutoCombatConfig,
  type BaseClass,
  type ClientMessage,
  type Evolution,
  type HuntArea,
  type Job,
  type Element,
  type EquipSlot,
  type StatusAilment,
  type Vec2,
  FLY_WING_AUTO,
} from "../../shared/protocol.ts";
import { EQUIP_SLOTS } from "./character.ts";

export type ParseResult = { ok: true; msg: ClientMessage } | { ok: false; reason: string };

type Fail = { ok: false; reason: string };

/** Champs autorisés pour chaque type de message (obligatoires puis optionnels). */
const SHAPES: Record<ClientMessage["t"], { required: string[]; optional: string[] }> = {
  hello: { required: ["t", "protocol", "name"], optional: ["token", "job"] },
  move: { required: ["t", "seq", "dir"], optional: [] },
  move_to: { required: ["t", "pos"], optional: [] },
  use_skill: { required: ["t", "skill", "target"], optional: [] },
  use_support: { required: ["t"], optional: [] },
  focus: { required: ["t", "target"], optional: [] },
  auto_toggle: { required: ["t", "enabled"], optional: [] },
  auto_config: { required: ["t", "config"], optional: [] },
  equip: { required: ["t", "item"], optional: [] },
  unequip: { required: ["t", "slot"], optional: [] },
  raise_attribute: { required: ["t", "attribute", "amount"], optional: [] },
  sit: { required: ["t", "sitting"], optional: [] },
  set_build: { required: ["t", "build"], optional: [] },
  reset_attributes: { required: ["t"], optional: [] },
  evolve: { required: ["t", "job"], optional: [] },
  learn_skill: { required: ["t", "skill"], optional: [] },
  reset_skills: { required: ["t", "tree"], optional: [] },
  use_item: { required: ["t", "item"], optional: ["target"] },
  buy: { required: ["t", "item", "quantity"], optional: [] },
  storage_deposit: { required: ["t", "item", "quantity"], optional: [] },
  storage_withdraw: { required: ["t", "item", "quantity"], optional: [] },
  cart_put: { required: ["t", "item", "quantity"], optional: [] },
  cart_take: { required: ["t", "item", "quantity"], optional: [] },
  forge_ranking: { required: ["t"], optional: [] },
  homun_create: { required: ["t", "species"], optional: [] },
  homun_learn: { required: ["t", "skill"], optional: [] },
  homun_evolve: { required: ["t"], optional: [] },
  quest_claim: { required: ["t", "quest"], optional: [] },
  quest_take: { required: ["t"], optional: [] },
  quest_auto: { required: ["t", "enabled"], optional: [] },
  craft: { required: ["t", "recipe", "stars"], optional: ["element"] },
  refine: { required: ["t", "item"], optional: [] },
  forge_affix: { required: ["t", "item"], optional: [] },
  insert_soul: { required: ["t", "soul", "item"], optional: [] },
  salvage: { required: ["t", "item", "quantity"], optional: [] },
  bonus_toggle: { required: ["t", "enabled"], optional: [] },
  apply_reference_build: { required: ["t", "id"], optional: [] },
  party_invite: { required: ["t", "name"], optional: [] },
  party_answer: { required: ["t", "from", "accept"], optional: [] },
  party_leave: { required: ["t"], optional: [] },
  party_kick: { required: ["t", "name"], optional: [] },
  vend_open: { required: ["t", "title", "entries"], optional: [] },
  vend_close: { required: ["t"], optional: [] },
  vend_browse: { required: ["t", "vendor"], optional: [] },
  vend_buy: { required: ["t", "vendor", "item", "quantity", "price"], optional: [] },
  chat: { required: ["t", "channel", "text"], optional: [] },
  ping: { required: ["t", "clientTime"], optional: [] },
};


/** Longueur maximale d'un identifiant (entité, compétence, objet, type de monstre). */
const MAX_ID_LENGTH = 64;
const MAX_TOKEN_LENGTH = 128;
/** Tolérance sur la norme de `move.dir` (le contrat refuse au-delà de 1,001). */
const DIR_NORM_TOLERANCE = 1e-3;
/** Bornes des listes de la configuration d'auto-combat. */
const MAX_SKILL_ORDER = AUTO_SKILL_SLOTS;
const MAX_TARGET_TYPES = 32;
/** Crans d'un attribut en un message : de 1 à 98 (de 1 à 99). */
const MAX_RAISE = ATTRIBUTE_MAX - ATTRIBUTE_MIN;
/** Borne de forme pour une quantité déposée ou reprise au coffre. */
const MAX_STACK_QUANTITY = 1_000_000;

/** Caractères de contrôle (C0, DEL, C1) : refusés dans les noms et le chat. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

function fail(reason: string): Fail {
  return { ok: false, reason };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isId(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= MAX_ID_LENGTH;
}

function checkKeys(obj: Record<string, unknown>, required: string[], optional: string[] = []): string | null {
  for (const key of required) {
    if (!(key in obj)) return `champ manquant : ${key}`;
  }
  for (const key of Object.keys(obj)) {
    if (!required.includes(key) && !optional.includes(key)) return `champ inconnu : ${key}`;
  }
  return null;
}

function parseVec2(v: unknown, field: string): Vec2 | Fail {
  if (!isPlainObject(v)) return fail(`${field} doit être un objet {x, y}`);
  const keyError = checkKeys(v, ["x", "y"]);
  if (keyError) return fail(`${field} : ${keyError}`);
  if (!isFiniteNumber(v.x) || !isFiniteNumber(v.y)) return fail(`${field}.x et ${field}.y doivent être des nombres finis`);
  return { x: v.x, y: v.y };
}

/** Normalise un texte libre (nom, chat), ou renvoie null s'il est invalide. */
export function normalizeText(raw: string, min: number, max: number): string | null {
  const text = raw.trim().normalize("NFC");
  const length = [...text].length;
  if (length < min || length > max) return null;
  if (CONTROL_CHARS.test(text)) return null;
  return text;
}

/** Normalise un nom de personnage, ou renvoie null s'il est invalide. */
export function normalizeName(raw: string): string | null {
  return normalizeText(raw, LIMITS.nameMin, LIMITS.nameMax);
}

function parseAutoConfig(v: unknown): AutoCombatConfig | Fail {
  if (!isPlainObject(v)) return fail("config doit être un objet");
  const keyError = checkKeys(v, ["skillOrder", "supportOrder", "targets", "potionBelowPct", "restBelowPct", "hunt", "cureAilments", "bosses"], ["buffPotions", "retaliate", "flyWingAfterSec", "joinRifts"]);
  if (keyError) return fail(`config : ${keyError}`);

  const order = v.skillOrder;
  if (!Array.isArray(order) || order.length > MAX_SKILL_ORDER || !order.every(isId)) {
    return fail(`config.skillOrder : liste d'au plus ${MAX_SKILL_ORDER} identifiants`);
  }
  if (new Set(order).size !== order.length) return fail("config.skillOrder : doublon");
  const support = v.supportOrder;
  if (!Array.isArray(support) || support.length > SUPPORT_SKILL_SLOTS || !support.every(isId)) {
    return fail(`config.supportOrder : liste d'au plus ${SUPPORT_SKILL_SLOTS} identifiants`);
  }
  if (new Set(support).size !== support.length) return fail("config.supportOrder : doublon");

  const targets = v.targets;
  if (targets !== "all") {
    if (!Array.isArray(targets) || targets.length > MAX_TARGET_TYPES || !targets.every(isId)) {
      return fail(`config.targets : "all" ou liste d'au plus ${MAX_TARGET_TYPES} types de monstres`);
    }
  }

  const pct = v.potionBelowPct;
  if (pct !== null && (!Number.isInteger(pct) || (pct as number) < 0 || (pct as number) > 100)) {
    return fail("config.potionBelowPct : entier de 0 à 100, ou null");
  }
  const rest = v.restBelowPct;
  if (rest !== null && (!Number.isInteger(rest) || (rest as number) < 1 || (rest as number) > 99)) {
    return fail("config.restBelowPct : entier de 1 à 99, ou null");
  }
  const hunt = parseHunt(v.hunt);
  if ("ok" in hunt) return hunt;
  const cure = v.cureAilments;
  if (!Array.isArray(cure) || !cure.every((a) => (CURABLE_AILMENTS as readonly unknown[]).includes(a)) || new Set(cure).size !== cure.length) {
    return fail("config.cureAilments : liste sans doublon d'états soignables (CURABLE_AILMENTS)");
  }
  const bosses = v.bosses;
  if (bosses !== "avoid" && bosses !== "focus") return fail('config.bosses : "avoid" ou "focus"');
  if (v.buffPotions !== undefined && typeof v.buffPotions !== "boolean") return fail("config.buffPotions : booléen");
  if (v.retaliate !== undefined && typeof v.retaliate !== "boolean") return fail("config.retaliate : booléen");
  if (v.joinRifts !== undefined && typeof v.joinRifts !== "boolean") return fail("config.joinRifts : booléen");
  const fly = v.flyWingAfterSec;
  if (fly !== undefined && fly !== null && (!Number.isInteger(fly) || (fly as number) < FLY_WING_AUTO.min || (fly as number) > FLY_WING_AUTO.max)) {
    return fail(`config.flyWingAfterSec : entier de ${FLY_WING_AUTO.min} à ${FLY_WING_AUTO.max}, ou null`);
  }
  return {
    skillOrder: [...(order as string[])],
    supportOrder: [...(support as string[])],
    targets: targets === "all" ? "all" : [...(targets as string[])],
    potionBelowPct: pct as number | null,
    restBelowPct: rest as number | null,
    hunt,
    cureAilments: [...(cure as StatusAilment[])],
    bosses,
    ...(v.buffPotions ? { buffPotions: true } : {}),
    ...(v.retaliate === false ? { retaliate: false } : {}),
    ...(typeof fly === "number" ? { flyWingAfterSec: fly } : {}),
    ...(v.joinRifts === false ? { joinRifts: false } : {}),
  };
}

function parseHunt(v: unknown): HuntArea | Fail {
  const err = fail('config.hunt : { mode: "zone" }, { mode: "radius", tiles: 1 à 30 } ou { mode: "in_place" }');
  if (!isPlainObject(v)) return err;
  if (v.mode === "zone" || v.mode === "in_place") return checkKeys(v, ["mode"]) ? err : { mode: v.mode };
  if (v.mode !== "radius" || checkKeys(v, ["mode", "tiles"])) return err;
  if (typeof v.tiles !== "number" || !Number.isFinite(v.tiles) || v.tiles < 1 || v.tiles > 30) return err;
  return { mode: "radius", tiles: v.tiles };
}

/** Analyse une trame texte reçue du client. */
export function parseClientMessage(raw: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return fail("JSON invalide");
  }
  if (!isPlainObject(data)) return fail("un objet JSON est attendu");

  const t = data.t;
  if (typeof t !== "string" || !Object.hasOwn(SHAPES, t)) return fail("type de message inconnu");
  const type = t as ClientMessage["t"];

  const keyError = checkKeys(data, SHAPES[type].required, SHAPES[type].optional);
  if (keyError) return fail(keyError);

  switch (type) {
    case "hello": {
      if (!Number.isInteger(data.protocol)) return fail("protocol doit être un entier");
      if (typeof data.name !== "string") return fail("name doit être une chaîne");
      const name = normalizeName(data.name);
      if (name === null) {
        return fail(`name : ${LIMITS.nameMin} à ${LIMITS.nameMax} caractères, sans caractère de contrôle`);
      }
      if ("token" in data) {
        if (typeof data.token !== "string" || data.token.length === 0 || data.token.length > MAX_TOKEN_LENGTH) {
          return fail("token invalide");
        }
      }
      if ("job" in data && (typeof data.job !== "string" || !BASE_CLASSES.includes(data.job as BaseClass))) {
        return fail(`job : ${BASE_CLASSES.join(", ")}`);
      }
      return {
        ok: true,
        msg: {
          t: "hello",
          protocol: data.protocol as number,
          name,
          ...("token" in data ? { token: data.token as string } : {}),
          ...("job" in data ? { job: data.job as BaseClass } : {}),
        },
      };
    }

    case "move": {
      if (!Number.isSafeInteger(data.seq) || (data.seq as number) < 0) return fail("seq doit être un entier positif");
      const dir = parseVec2(data.dir, "dir");
      if ("ok" in dir) return dir;
      if (Math.hypot(dir.x, dir.y) > 1 + DIR_NORM_TOLERANCE) return fail("dir doit être normalisé ou nul");
      return { ok: true, msg: { t: "move", seq: data.seq as number, dir } };
    }

    case "move_to": {
      const pos = parseVec2(data.pos, "pos");
      if ("ok" in pos) return pos;
      return { ok: true, msg: { t: "move_to", pos } };
    }

    case "use_skill": {
      if (!isId(data.skill)) return fail("skill invalide");
      if (data.target !== null && !isId(data.target)) return fail("target : identifiant ou null");
      return { ok: true, msg: { t: "use_skill", skill: data.skill, target: data.target as string | null } };
    }

    case "use_support":
      return { ok: true, msg: { t: "use_support" } };

    case "focus": {
      if (data.target !== null && !isId(data.target)) return fail("target : identifiant ou null");
      return { ok: true, msg: { t: "focus", target: data.target as string | null } };
    }

    case "auto_toggle": {
      if (typeof data.enabled !== "boolean") return fail("enabled doit être un booléen");
      return { ok: true, msg: { t: "auto_toggle", enabled: data.enabled } };
    }

    case "auto_config": {
      const cfg = parseAutoConfig(data.config);
      if ("ok" in cfg) return cfg;
      return { ok: true, msg: { t: "auto_config", config: cfg } };
    }

    case "equip": {
      if (!isId(data.item)) return fail("item invalide");
      if (data.offhand !== undefined && data.offhand !== true) return fail("offhand invalide");
      return { ok: true, msg: { t: "equip", item: data.item, ...(data.offhand === true ? { offhand: true as const } : {}) } };
    }

    case "unequip": {
      if (typeof data.slot !== "string" || !EQUIP_SLOTS.includes(data.slot as EquipSlot)) {
        return fail(`slot : ${EQUIP_SLOTS.join(", ")}`);
      }
      return { ok: true, msg: { t: "unequip", slot: data.slot as EquipSlot } };
    }

    case "raise_attribute": {
      if (typeof data.attribute !== "string" || !ATTRIBUTES.includes(data.attribute as Attribute)) {
        return fail(`attribute : ${ATTRIBUTES.join(", ")}`);
      }
      if (!Number.isInteger(data.amount) || (data.amount as number) < 1 || (data.amount as number) > MAX_RAISE) {
        return fail(`amount : entier de 1 à ${MAX_RAISE}`);
      }
      return { ok: true, msg: { t: "raise_attribute", attribute: data.attribute as Attribute, amount: data.amount as number } };
    }

    case "sit": {
      if (typeof data.sitting !== "boolean") return fail("sitting doit être un booléen");
      return { ok: true, msg: { t: "sit", sitting: data.sitting } };
    }

    case "set_build": {
      if (!Number.isInteger(data.build) || (data.build as number) < 0 || (data.build as number) >= BUILD_SLOTS) {
        return fail(`build : entier de 0 à ${BUILD_SLOTS - 1}`);
      }
      return { ok: true, msg: { t: "set_build", build: data.build as number } };
    }

    case "reset_attributes":
      return { ok: true, msg: { t: "reset_attributes" } };

    case "evolve": {
      if (typeof data.job !== "string" || !EVOLUTIONS.includes(data.job as Evolution)) return fail(`job : ${EVOLUTIONS.join(", ")}`);
      return { ok: true, msg: { t: "evolve", job: data.job as Evolution } };
    }

    case "learn_skill": {
      if (!isId(data.skill)) return fail("skill invalide");
      return { ok: true, msg: { t: "learn_skill", skill: data.skill } };
    }

    case "reset_skills": {
      if (data.tree !== "base" && data.tree !== "evolution") return fail('tree : "base" ou "evolution"');
      return { ok: true, msg: { t: "reset_skills", tree: data.tree } };
    }

    case "use_item": {
      if (!isId(data.item)) return fail("item invalide");
      if (data.target !== undefined && !isId(data.target)) return fail("target : identifiant");
      return { ok: true, msg: { t: "use_item", item: data.item, ...(data.target !== undefined ? { target: data.target as string } : {}) } };
    }

    case "buy": {
      if (!isId(data.item)) return fail("item invalide");
      if (!Number.isInteger(data.quantity) || (data.quantity as number) < 1 || (data.quantity as number) > LIMITS.buyMax) {
        return fail(`quantity : entier de 1 à ${LIMITS.buyMax}`);
      }
      return { ok: true, msg: { t: "buy", item: data.item, quantity: data.quantity as number } };
    }

    case "storage_deposit":
    case "storage_withdraw":
    case "cart_put":
    case "cart_take": {
      if (!isId(data.item)) return fail("item invalide");
      // La quantité réelle est bornée par la pile, vérifiée par la simulation.
      if (!Number.isInteger(data.quantity) || (data.quantity as number) < 1 || (data.quantity as number) > MAX_STACK_QUANTITY) {
        return fail(`quantity : entier de 1 à ${MAX_STACK_QUANTITY}`);
      }
      return { ok: true, msg: { t: type, item: data.item, quantity: data.quantity as number } };
    }

    case "quest_take":
      return { ok: true, msg: { t: "quest_take" } };

    case "forge_ranking":
      return { ok: true, msg: { t: "forge_ranking" } };

    case "homun_create":
      if (!(HOMUN_SPECIES as readonly unknown[]).includes(data.species)) return fail("species inconnue");
      return { ok: true, msg: { t: "homun_create", species: data.species as HomunSpecies } };
    case "homun_learn":
      if (!isId(data.skill)) return fail("skill invalide");
      return { ok: true, msg: { t: "homun_learn", skill: data.skill } };
    case "homun_evolve":
      return { ok: true, msg: { t: "homun_evolve" } };

    case "craft": {
      if (!isId(data.recipe)) return fail("recipe invalide");
      if (!Number.isInteger(data.stars) || (data.stars as number) < 0 || (data.stars as number) > 3) return fail("stars : entier de 0 à 3");
      if (data.element !== undefined && !(ELEMENTS as readonly unknown[]).includes(data.element)) return fail("element inconnu");
      const element = data.element as Element | undefined;
      return { ok: true, msg: { t: "craft", recipe: data.recipe, stars: data.stars as number, ...(element ? { element } : {}) } };
    }

    case "refine":
    case "forge_affix": {
      if (!isId(data.item)) return fail("item invalide");
      return { ok: true, msg: { t: type, item: data.item } };
    }

    case "insert_soul": {
      if (!isId(data.soul) || !isId(data.item)) return fail("soul et item : identifiants attendus");
      return { ok: true, msg: { t: "insert_soul", soul: data.soul, item: data.item } };
    }

    case "bonus_toggle":
      if (typeof data.enabled !== "boolean") return fail("enabled doit être un booléen");
      return { ok: true, msg: { t: "bonus_toggle", enabled: data.enabled } };

    case "apply_reference_build":
      if (!isId(data.id)) return fail("id invalide");
      return { ok: true, msg: { t: "apply_reference_build", id: data.id } };

    case "salvage": {
      if (!isId(data.item)) return fail("item invalide");
      if (!Number.isInteger(data.quantity) || (data.quantity as number) < 1 || (data.quantity as number) > MAX_STACK_QUANTITY) {
        return fail(`quantity : entier de 1 à ${MAX_STACK_QUANTITY}`);
      }
      return { ok: true, msg: { t: "salvage", item: data.item, quantity: data.quantity as number } };
    }

    case "quest_auto":
      if (typeof data.enabled !== "boolean") return fail("enabled : booléen attendu");
      return { ok: true, msg: { t: "quest_auto", enabled: data.enabled } };

    case "quest_claim": {
      if (!isId(data.quest)) return fail("quest invalide");
      return { ok: true, msg: { t: "quest_claim", quest: data.quest } };
    }

    case "party_invite":
    case "party_kick": {
      const name = typeof data.name === "string" ? normalizeName(data.name) : null;
      if (name === null) return fail(`name : ${LIMITS.nameMin} à ${LIMITS.nameMax} caractères, sans caractère de contrôle`);
      return { ok: true, msg: { t: type, name } };
    }

    case "party_answer": {
      const from = typeof data.from === "string" ? normalizeName(data.from) : null;
      if (from === null) return fail(`from : ${LIMITS.nameMin} à ${LIMITS.nameMax} caractères, sans caractère de contrôle`);
      if (typeof data.accept !== "boolean") return fail("accept doit être un booléen");
      return { ok: true, msg: { t: "party_answer", from, accept: data.accept } };
    }

    case "party_leave":
      return { ok: true, msg: { t: "party_leave" } };

    // Échoppe (2.17) : ici la forme seulement ; bornes, doublons et titre sont vérifiés par la simulation
    // (refus `invalid_item`), comme le reste du sens.
    case "vend_open": {
      if (typeof data.title !== "string" || data.title.length > 4 * VENDING.titleMax) return fail("title doit être une chaîne courte");
      const raw = data.entries;
      if (!Array.isArray(raw) || raw.length > VENDING.slots) return fail(`entries : liste d'au plus ${VENDING.slots} lignes`);
      const entries: Array<{ item: string; quantity: number; price: number }> = [];
      for (const e of raw) {
        if (!isPlainObject(e) || checkKeys(e, ["item", "quantity", "price"])) return fail("entries : lignes { item, quantity, price }");
        if (!isId(e.item) || !Number.isSafeInteger(e.quantity) || !Number.isSafeInteger(e.price)) {
          return fail("entries : item identifiant, quantity et price entiers");
        }
        entries.push({ item: e.item, quantity: e.quantity as number, price: e.price as number });
      }
      return { ok: true, msg: { t: "vend_open", title: data.title, entries } };
    }

    case "vend_close":
      return { ok: true, msg: { t: "vend_close" } };

    case "vend_browse": {
      if (!isId(data.vendor)) return fail("vendor invalide");
      return { ok: true, msg: { t: "vend_browse", vendor: data.vendor } };
    }

    case "vend_buy": {
      if (!isId(data.vendor) || !isId(data.item)) return fail("vendor et item : identifiants attendus");
      if (!Number.isInteger(data.quantity) || (data.quantity as number) < 1 || (data.quantity as number) > MAX_STACK_QUANTITY) {
        return fail(`quantity : entier de 1 à ${MAX_STACK_QUANTITY}`);
      }
      if (!Number.isInteger(data.price) || (data.price as number) < 1 || (data.price as number) > VENDING.priceMax) {
        return fail(`price : entier de 1 à ${VENDING.priceMax}`);
      }
      return { ok: true, msg: { t: "vend_buy", vendor: data.vendor, item: data.item, quantity: data.quantity as number, price: data.price as number } };
    }

    case "chat": {
      if (data.channel !== "zone" && data.channel !== "global" && data.channel !== "party") {
        return fail('channel : "zone", "global" ou "party"');
      }
      if (typeof data.text !== "string") return fail("text doit être une chaîne");
      const text = normalizeText(data.text, 1, LIMITS.chatMax);
      if (text === null) return fail(`text : 1 à ${LIMITS.chatMax} caractères, sans caractère de contrôle`);
      return { ok: true, msg: { t: "chat", channel: data.channel, text } };
    }

    case "ping": {
      if (!isFiniteNumber(data.clientTime)) return fail("clientTime doit être un nombre fini");
      return { ok: true, msg: { t: "ping", clientTime: data.clientTime } };
    }
  }
}
