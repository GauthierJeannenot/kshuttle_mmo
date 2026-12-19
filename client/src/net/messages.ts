/**
 * Décodage défensif des messages serveur.
 * Le serveur fait autorité mais le client ne doit jamais planter sur une trame inattendue.
 */
import type { ServerMessage } from "../../../shared/protocol";

const SERVER_TYPES = new Set<ServerMessage["t"]>([
  "welcome",
  "snapshot",
  "zone_change",
  "self",
  "inventory",
  "loot",
  "hunt_reward",
  "storage",
  "cart",
  "forge_ranking",
  "vend_shop",
  "vend_sold",
  "vend_closed",
  "quest_reward",
  "craft_result",
  "refine_result",
  "affix_result",
  "salvage_result",
  "announce",
  "boss_status",
  "mvp",
  "mvp_reward",
  "rift",
  "rift_reward",
  "boss_bonus",
  "party_invite",
  "party_declined",
  "party",
  "rejected",
  "chat",
  "event",
  "pong",
  "error",
]);

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isZone(v: unknown): boolean {
  return (
    isObject(v) &&
    typeof v.id === "string" &&
    typeof v.width === "number" &&
    typeof v.height === "number" &&
    Array.isArray(v.tiles)
  );
}

function isSelf(v: unknown): boolean {
  return (
    isObject(v) &&
    typeof v.level === "number" &&
    typeof v.xp === "number" &&
    // Contrat 2.7 : attributs et stats dérivées.
    isObject(v.attributes) &&
    isObject(v.derived) &&
    typeof v.unspentPoints === "number" &&
    isObject(v.autoCombat) &&
    isObject(v.autoCombat.config) &&
    isObject(v.equipment) &&
    isObject(v.cooldownsUntil)
  );
}

function isItem(v: unknown): boolean {
  return isObject(v) && typeof v.uid === "string" && typeof v.name === "string" && typeof v.rarity === "string";
}

/** Ligne d'échoppe (2.17). */
function isVendingEntry(v: unknown): boolean {
  return isObject(v) && isItem(v.item) && typeof v.price === "number";
}

function isParty(v: unknown): boolean {
  return (
    isObject(v) &&
    typeof v.leader === "string" &&
    Array.isArray(v.members) &&
    v.members.every(
      (m) =>
        isObject(m) &&
        typeof m.id === "string" &&
        typeof m.name === "string" &&
        typeof m.level === "number" &&
        typeof m.zone === "string" &&
        typeof m.hp === "number" &&
        typeof m.maxHp === "number",
    )
  );
}

/** Renvoie le message décodé, ou null si la trame n'est pas un message serveur valide. */
export function parseServerMessage(raw: string): ServerMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(data) || typeof data.t !== "string") return null;
  if (!SERVER_TYPES.has(data.t as ServerMessage["t"])) return null;
  switch (data.t) {
    case "welcome":
      if (typeof data.you !== "string" || typeof data.token !== "string" || !isZone(data.zone)) return null;
      if (!Array.isArray(data.skills) || !isSelf(data.self) || !Array.isArray(data.inventory)) return null;
      if (!data.inventory.every(isItem)) return null;
      // Contrat 2.4 : coffre (absent = vide, pour ne pas planter sur un serveur plus ancien).
      if (data.storage !== undefined && (!Array.isArray(data.storage) || !data.storage.every(isItem))) return null;
      // Contrat 2.16 : chariot (absent = vide).
      if (data.cart !== undefined && (!Array.isArray(data.cart) || !data.cart.every(isItem))) return null;
      // Contrat 2.21 : compétences d'homoncule (absentes = aucune).
      if (data.homunSkills !== undefined && (!Array.isArray(data.homunSkills) || !data.homunSkills.every((k) => isObject(k) && typeof k.id === "string" && typeof k.name === "string"))) return null;
      // Contrat 2.9 : recettes de la forge (absentes = aucune).
      if (data.recipes !== undefined && (!Array.isArray(data.recipes) || !data.recipes.every((r) => isObject(r) && typeof r.id === "string" && isItem(r.item)))) return null;
      break;
    case "snapshot":
      if (
        typeof data.tick !== "number" ||
        typeof data.serverTime !== "number" ||
        typeof data.ackSeq !== "number" ||
        !Array.isArray(data.entities)
      ) {
        return null;
      }
      break;
    case "zone_change":
      if (!isZone(data.zone)) return null;
      break;
    case "self":
      if (!isSelf(data.self)) return null;
      break;
    case "inventory":
      if (!Array.isArray(data.items) || !data.items.every(isItem)) return null;
      break;
    case "loot":
      if (!Array.isArray(data.items) || !data.items.every(isItem)) return null;
      break;
    case "storage":
    case "cart":
      if (!Array.isArray(data.items) || !data.items.every(isItem)) return null;
      break;
    case "forge_ranking":
      if (typeof data.points !== "number" || !Array.isArray(data.entries)) return null;
      if (!data.entries.every((e) => isObject(e) && typeof e.name === "string" && typeof e.points === "number")) return null;
      break;
    case "vend_shop":
      if (typeof data.vendor !== "string" || typeof data.title !== "string") return null;
      if (!Array.isArray(data.entries) || !data.entries.every(isVendingEntry)) return null;
      break;
    case "vend_sold":
      if (!isObject(data.sale) || typeof data.sale.buyer !== "string" || typeof data.sale.name !== "string") return null;
      if (typeof data.sale.quantity !== "number" || typeof data.sale.price !== "number") return null;
      break;
    case "vend_closed":
      if (typeof data.vendor !== "string" || !["closed", "sold_out", "died"].includes(data.reason as string)) return null;
      break;
    case "quest_reward":
      if (typeof data.quest !== "string" || typeof data.currency !== "number" || typeof data.xp !== "number") return null;
      if (!Array.isArray(data.items) || !data.items.every(isItem)) return null;
      break;
    case "hunt_reward":
      if (typeof data.monsterType !== "string" || typeof data.kills !== "number") return null;
      if (!Array.isArray(data.items) || !data.items.every(isItem)) return null;
      break;
    case "craft_result":
      if (typeof data.recipe !== "string" || typeof data.success !== "boolean" || typeof data.chance !== "number") return null;
      if (data.item !== undefined && !isItem(data.item)) return null;
      break;
    case "refine_result":
      if (typeof data.item !== "string" || typeof data.name !== "string" || typeof data.success !== "boolean" || typeof data.refine !== "number") return null;
      break;
    case "affix_result":
      if (!isItem(data.item)) return null;
      break;
    case "salvage_result":
      if (typeof data.currency !== "number") return null;
      break;
    case "announce":
      if (typeof data.player !== "string" || typeof data.item !== "string" || typeof data.refine !== "number") return null;
      break;
    case "boss_status":
      if (!isObject(data.status) || typeof data.status.monsterType !== "string" || typeof data.status.alive !== "boolean") return null;
      break;
    case "mvp":
      if (typeof data.monsterType !== "string" || typeof data.mvp !== "string" || !Array.isArray(data.party)) return null;
      break;
    case "mvp_reward":
      if (typeof data.monsterType !== "string" || typeof data.xp !== "number") return null;
      if (!Array.isArray(data.items) || !data.items.every(isItem)) return null;
      break;
    case "rift":
      if (typeof data.status !== "string" || !isObject(data.rift) || typeof data.rift.zone !== "string" || !isObject(data.rift.pos)) return null;
      break;
    case "rift_reward":
      if (typeof data.xp !== "number" || !Array.isArray(data.items) || !data.items.every(isItem)) return null;
      break;
    case "boss_bonus":
      if (typeof data.monsterType !== "string" || typeof data.kind !== "string" || typeof data.xp !== "number") return null;
      if (!Array.isArray(data.items) || !data.items.every(isItem)) return null;
      break;
    case "party_invite":
      if (typeof data.from !== "string") return null;
      break;
    case "party_declined":
      if (typeof data.name !== "string") return null;
      break;
    case "party":
      if (data.party !== null && !isParty(data.party)) return null;
      break;
    case "rejected":
      if (typeof data.action !== "string" || typeof data.reason !== "string") return null;
      break;
    case "chat":
      if (typeof data.channel !== "string" || typeof data.from !== "string" || typeof data.text !== "string") return null;
      break;
    case "event":
      if (typeof data.kind !== "string") return null;
      // `skill` et `cast` n'ont pas de `target` obligatoire (peut être null) mais ont toujours une source.
      if (data.kind === "skill" || data.kind === "cast" || data.kind === "cast_cancel" ? typeof data.source !== "string" : typeof data.target !== "string") return null;
      break;
    case "pong":
      if (typeof data.clientTime !== "number") return null;
      break;
  }
  return data as unknown as ServerMessage;
}
