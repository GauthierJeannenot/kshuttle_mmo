/**
 * Commandes de chat (préfixe « / »). Seules les commandes de groupe existent pour l'instant.
 */

export type ChatCommand =
  | { kind: "invite"; name: string }
  | { kind: "leave" }
  | { kind: "kick"; name: string }
  | { kind: "party"; text: string }
  | { kind: "unknown" };

/** Aide affichée quand une commande est inconnue ou incomplète. */
export const COMMAND_HELP = "Commandes : /inviter Nom, /quitter, /exclure Nom, /g message (canal de groupe)";

/** Analyse une saisie de chat ; `null` = message ordinaire (sans « / »). */
export function parseCommand(raw: string): ChatCommand | null {
  const text = raw.trim();
  if (!text.startsWith("/")) return null;
  const match = /^\/(\S+)\s*(.*)$/s.exec(text);
  if (!match) return { kind: "unknown" };
  const verb = match[1]!.toLowerCase();
  const arg = match[2]!.trim();
  switch (verb) {
    case "inviter":
    case "invite":
      return arg ? { kind: "invite", name: arg } : { kind: "unknown" };
    case "quitter":
    case "leave":
      return arg ? { kind: "unknown" } : { kind: "leave" };
    case "exclure":
    case "kick":
      return arg ? { kind: "kick", name: arg } : { kind: "unknown" };
    case "g":
    case "groupe":
      return arg ? { kind: "party", text: arg } : { kind: "unknown" };
    default:
      return { kind: "unknown" };
  }
}
