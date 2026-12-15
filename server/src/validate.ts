/**
 * Validation stricte des messages entrants.
 *
 * Tout message qui ne correspond pas exactement à une variante de `ClientMessage`
 * (type inconnu, champ manquant, champ en trop, mauvais type, valeur hors bornes)
 * est rejeté. Le serveur répond alors `error` / `bad_message`.
 */

import type { ClientMessage } from "../../shared/protocol.ts";
import { config } from "./config.ts";

export type ParseResult = { ok: true; msg: ClientMessage } | { ok: false; reason: string };

/** Champs autorisés pour chaque type de message (obligatoires puis optionnels). */
const SHAPES: Record<ClientMessage["t"], { required: string[]; optional: string[] }> = {
  hello: { required: ["t", "protocol", "name"], optional: ["token"] },
  move: { required: ["t", "seq", "dir"], optional: [] },
  attack: { required: ["t", "target"], optional: [] },
  chat: { required: ["t", "text"], optional: [] },
  ping: { required: ["t", "clientTime"], optional: [] },
};

const MAX_ID_LENGTH = 64;
const MAX_TOKEN_LENGTH = 128;
/** Tolérance sur la norme de `move.dir` (le client envoie un vecteur normalisé ou nul). */
const DIR_NORM_TOLERANCE = 1e-3;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Caractères de contrôle (C0, DEL, C1) : refusés dans les noms et le chat. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

function checkKeys(obj: Record<string, unknown>, t: ClientMessage["t"]): string | null {
  const shape = SHAPES[t];
  for (const key of shape.required) {
    if (!(key in obj)) return `champ manquant : ${key}`;
  }
  for (const key of Object.keys(obj)) {
    if (!shape.required.includes(key) && !shape.optional.includes(key)) return `champ inconnu : ${key}`;
  }
  return null;
}

/** Normalise un nom de personnage, ou renvoie null s'il est invalide. */
export function normalizeName(raw: string): string | null {
  const name = raw.trim().normalize("NFC");
  const length = [...name].length;
  if (length < config.name.minLength || length > config.name.maxLength) return null;
  if (CONTROL_CHARS.test(name)) return null;
  return name;
}

/** Analyse une trame texte reçue du client. */
export function parseClientMessage(raw: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "JSON invalide" };
  }
  if (!isPlainObject(data)) return { ok: false, reason: "un objet JSON est attendu" };

  const t = data.t;
  if (typeof t !== "string" || !Object.hasOwn(SHAPES, t)) return { ok: false, reason: "type de message inconnu" };
  const type = t as ClientMessage["t"];

  const keyError = checkKeys(data, type);
  if (keyError) return { ok: false, reason: keyError };

  switch (type) {
    case "hello": {
      if (!Number.isInteger(data.protocol)) return { ok: false, reason: "protocol doit être un entier" };
      if (typeof data.name !== "string") return { ok: false, reason: "name doit être une chaîne" };
      const name = normalizeName(data.name);
      if (name === null) {
        return { ok: false, reason: `name : ${config.name.minLength} à ${config.name.maxLength} caractères, sans caractère de contrôle` };
      }
      if ("token" in data) {
        if (typeof data.token !== "string" || data.token.length === 0 || data.token.length > MAX_TOKEN_LENGTH) {
          return { ok: false, reason: "token invalide" };
        }
        return { ok: true, msg: { t: "hello", protocol: data.protocol as number, name, token: data.token } };
      }
      return { ok: true, msg: { t: "hello", protocol: data.protocol as number, name } };
    }

    case "move": {
      if (!Number.isSafeInteger(data.seq) || (data.seq as number) < 0) {
        return { ok: false, reason: "seq doit être un entier positif" };
      }
      const dir = data.dir;
      if (!isPlainObject(dir)) return { ok: false, reason: "dir doit être un objet {x, y}" };
      const dirKeys = Object.keys(dir);
      if (dirKeys.length !== 2 || !("x" in dir) || !("y" in dir)) return { ok: false, reason: "dir doit contenir exactement x et y" };
      if (!isFiniteNumber(dir.x) || !isFiniteNumber(dir.y)) return { ok: false, reason: "dir.x et dir.y doivent être des nombres finis" };
      const norm = Math.hypot(dir.x, dir.y);
      if (norm > 1 + DIR_NORM_TOLERANCE) return { ok: false, reason: "dir doit être normalisé ou nul" };
      return { ok: true, msg: { t: "move", seq: data.seq as number, dir: { x: dir.x, y: dir.y } } };
    }

    case "attack": {
      if (typeof data.target !== "string" || data.target.length === 0 || data.target.length > MAX_ID_LENGTH) {
        return { ok: false, reason: "target invalide" };
      }
      return { ok: true, msg: { t: "attack", target: data.target } };
    }

    case "chat": {
      if (typeof data.text !== "string") return { ok: false, reason: "text doit être une chaîne" };
      const text = data.text.trim();
      if (text.length === 0 || [...text].length > config.chat.maxLength) {
        return { ok: false, reason: `text : 1 à ${config.chat.maxLength} caractères` };
      }
      if (CONTROL_CHARS.test(text)) return { ok: false, reason: "text contient des caractères de contrôle" };
      return { ok: true, msg: { t: "chat", text } };
    }

    case "ping": {
      if (!isFiniteNumber(data.clientTime)) return { ok: false, reason: "clientTime doit être un nombre fini" };
      return { ok: true, msg: { t: "ping", clientTime: data.clientTime } };
    }
  }
}
