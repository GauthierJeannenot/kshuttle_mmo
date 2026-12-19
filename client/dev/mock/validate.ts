/**
 * Validation stricte des messages client par le serveur FACTICE, à l'image de ce que promet le contrat :
 * un champ absent, en trop ou de mauvais type donne `bad_message`. Sert à repérer tôt les écarts du client.
 */
import { AUTO_SKILL_SLOTS, BASE_CLASSES, CURABLE_AILMENTS, SUPPORT_SKILL_SLOTS, EVOLUTIONS, BUILD_SLOTS, HOMUN_SPECIES, LIMITS } from "../../../shared/protocol";

type Check = (v: unknown) => boolean;

const isNum: Check = (v) => typeof v === "number" && Number.isFinite(v);
const isStr: Check = (v) => typeof v === "string";
const isBool: Check = (v) => typeof v === "boolean";
const isVec: Check = (v) => isObj(v) && exactKeys(v, { x: isNum, y: isNum }) === null;
const nullOr =
  (c: Check): Check =>
  (v) =>
    v === null || c(v);
const oneOf =
  (...values: string[]): Check =>
  (v) =>
    typeof v === "string" && values.includes(v);
const ATTRIBUTE = oneOf("str", "agi", "vit", "int", "dex", "luk");
const isPct = nullOr((x) => isNum(x) && Number.isInteger(x) && (x as number) >= 1 && (x as number) <= 99);
const SLOT = oneOf("head_top", "head_mid", "head_low", "armor", "weapon", "shield", "garment", "shoes", "accessory_1", "accessory_2");
const ELEMENT = oneOf("neutral", "water", "earth", "fire", "wind", "poison", "holy", "dark", "ghost", "undead");
// eslint-disable-next-line no-control-regex
const hasControl = (s: string) => /[\u0000-\u001f\u007f-\u009f]/.test(s);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function exactKeys(o: Record<string, unknown>, shape: Record<string, Check>, optional: string[] = []): string | null {
  for (const k of Object.keys(o)) if (!(k in shape)) return `champ en trop : ${k}`;
  for (const [k, check] of Object.entries(shape)) {
    if (!(k in o)) {
      if (optional.includes(k)) continue;
      return `champ manquant : ${k}`;
    }
    if (!check(o[k])) return `champ invalide : ${k}`;
  }
  return null;
}

const isHunt: Check = (v) =>
  isObj(v) &&
  (v.mode === "radius"
    ? exactKeys(v, { mode: isStr, tiles: (x) => isNum(x) && Number.isInteger(x) && (x as number) >= 1 && (x as number) <= 30 }) === null
    : (v.mode === "zone" || v.mode === "in_place") && exactKeys(v, { mode: isStr }) === null);

const isConfig: Check = (v) =>
  isObj(v) &&
  exactKeys(v, {
    skillOrder: (x) => Array.isArray(x) && x.length <= AUTO_SKILL_SLOTS && x.every(isStr),
    supportOrder: (x) => Array.isArray(x) && x.length <= SUPPORT_SKILL_SLOTS && x.every(isStr),
    targets: (x) => x === "all" || (Array.isArray(x) && x.every(isStr)),
    potionBelowPct: isPct,
    restBelowPct: isPct,
    hunt: isHunt,
    cureAilments: (x) => Array.isArray(x) && x.every((a) => (CURABLE_AILMENTS as readonly unknown[]).includes(a)) && new Set(x).size === x.length,
    bosses: (x) => x === "avoid" || x === "focus",
  }) === null;

const SHAPES: Record<string, { shape: Record<string, Check>; optional?: string[] }> = {
  hello: { shape: { t: isStr, protocol: isNum, name: isStr, token: isStr, job: oneOf(...BASE_CLASSES) }, optional: ["token", "job"] },
  move: { shape: { t: isStr, seq: isNum, dir: isVec } },
  move_to: { shape: { t: isStr, pos: isVec } },
  use_skill: { shape: { t: isStr, skill: isStr, target: nullOr(isStr) } },
  use_support: { shape: { t: isStr } },
  focus: { shape: { t: isStr, target: nullOr(isStr) } },
  auto_toggle: { shape: { t: isStr, enabled: isBool } },
  auto_config: { shape: { t: isStr, config: isConfig } },
  equip: { shape: { t: isStr, item: isStr } },
  unequip: { shape: { t: isStr, slot: SLOT } },
  raise_attribute: { shape: { t: isStr, attribute: ATTRIBUTE, amount: (v) => isNum(v) && Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 98 } },
  sit: { shape: { t: isStr, sitting: isBool } },
  bonus_toggle: { shape: { t: isStr, enabled: isBool } },
  set_build: { shape: { t: isStr, build: (v) => isNum(v) && Number.isInteger(v) && (v as number) >= 0 && (v as number) < BUILD_SLOTS } },
  reset_attributes: { shape: { t: isStr } },
  evolve: { shape: { t: isStr, job: oneOf(...EVOLUTIONS) } },
  learn_skill: { shape: { t: isStr, skill: isStr } },
  reset_skills: { shape: { t: isStr, tree: oneOf("base", "evolution") } },
  use_item: { shape: { t: isStr, item: isStr, target: isStr }, optional: ["target"] },
  buy: { shape: { t: isStr, item: isStr, quantity: isNum } },
  storage_deposit: { shape: { t: isStr, item: isStr, quantity: isNum } },
  storage_withdraw: { shape: { t: isStr, item: isStr, quantity: isNum } },
  cart_put: { shape: { t: isStr, item: isStr, quantity: isNum } },
  cart_take: { shape: { t: isStr, item: isStr, quantity: isNum } },
  forge_ranking: { shape: { t: isStr } },
  homun_create: { shape: { t: isStr, species: oneOf(...HOMUN_SPECIES) } },
  homun_learn: { shape: { t: isStr, skill: isStr } },
  homun_evolve: { shape: { t: isStr } },
  vend_open: {
    shape: {
      t: isStr,
      title: isStr,
      entries: (v) => Array.isArray(v) && v.every((e) => isObj(e) && exactKeys(e, { item: isStr, quantity: isNum, price: isNum }) === null),
    },
  },
  vend_close: { shape: { t: isStr } },
  vend_browse: { shape: { t: isStr, vendor: isStr } },
  vend_buy: { shape: { t: isStr, vendor: isStr, item: isStr, quantity: isNum, price: isNum } },
  quest_claim: { shape: { t: isStr, quest: isStr } },
  quest_take: { shape: { t: isStr } },
  quest_auto: { shape: { t: isStr, enabled: isBool } },
  chat: { shape: { t: isStr, channel: oneOf("zone", "global", "party"), text: isStr } },
  party_invite: { shape: { t: isStr, name: isStr } },
  party_answer: { shape: { t: isStr, from: isStr, accept: isBool } },
  party_leave: { shape: { t: isStr } },
  party_kick: { shape: { t: isStr, name: isStr } },
  craft: { shape: { t: isStr, recipe: isStr, stars: isNum, element: ELEMENT }, optional: ["element"] },
  refine: { shape: { t: isStr, item: isStr } },
  forge_affix: { shape: { t: isStr, item: isStr } },
  insert_soul: { shape: { t: isStr, soul: isStr, item: isStr } },
  salvage: { shape: { t: isStr, item: isStr, quantity: isNum } },
  ping: { shape: { t: isStr, clientTime: isNum } },
};

/** Renvoie une explication si le message est invalide, sinon null. */
export function validateClientMessage(data: unknown): string | null {
  if (!isObj(data) || typeof data.t !== "string") return "message sans type";
  const spec = SHAPES[data.t];
  if (!spec) return `type inconnu : ${data.t}`;
  const problem = exactKeys(data, spec.shape, spec.optional);
  if (problem) return `${data.t} : ${problem}`;
  if (data.t === "move") {
    const d = data.dir as { x: number; y: number };
    if (Math.hypot(d.x, d.y) > 1.001) return "move : direction de norme > 1,001";
  }
  if (data.t === "hello") {
    const name = (data.name as string).trim();
    if (name.length < LIMITS.nameMin || name.length > LIMITS.nameMax || hasControl(name)) return "hello : nom invalide";
  }
  for (const field of ["name", "from"] as const) {
    if (data.t.startsWith("party_") && typeof data[field] === "string") {
      const name = (data[field] as string).trim();
      if (name.length < LIMITS.nameMin || name.length > LIMITS.nameMax || hasControl(name)) return `${data.t} : nom invalide`;
    }
  }
  if (data.t === "chat") {
    const text = (data.text as string).trim();
    if (!text || text.length > LIMITS.chatMax || hasControl(text)) return "chat : texte invalide";
  }
  return null;
}
