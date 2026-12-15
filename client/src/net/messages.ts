/**
 * Décodage défensif des messages serveur.
 * Le serveur fait autorité mais le client ne doit jamais planter sur une trame inattendue.
 */
import type { ServerMessage } from "../../../shared/protocol";

const SERVER_TYPES = new Set<ServerMessage["t"]>([
  "welcome",
  "snapshot",
  "zone_change",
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
      break;
    case "snapshot":
      if (typeof data.tick !== "number" || typeof data.ackSeq !== "number" || !Array.isArray(data.entities)) {
        return null;
      }
      break;
    case "zone_change":
      if (!isZone(data.zone)) return null;
      break;
    case "event":
      if (typeof data.target !== "string" || typeof data.kind !== "string") return null;
      break;
    case "pong":
      if (typeof data.clientTime !== "number") return null;
      break;
  }
  return data as unknown as ServerMessage;
}
