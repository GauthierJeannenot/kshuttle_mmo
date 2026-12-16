/**
 * Configuration du client.
 *
 * Les constantes de simulation (vitesse, rayon, durée d'un tick) viennent de `shared/simulation.ts`,
 * les limites publiées de `shared/protocol.ts` (`LIMITS`) : le client n'en invente aucune.
 */
import { SERVER_TICK_HZ, SNAPSHOT_HZ } from "../../shared/protocol";

export const DEFAULT_SERVER_URL = "ws://localhost:8080";

/**
 * URL du serveur, par ordre de priorité :
 * 1. paramètre d'adresse `?server=ws://hote:port` ;
 * 2. variable Vite `VITE_SERVER_URL` (fichiers `.env*`) ;
 * 3. `ws://localhost:8080`.
 */
export function resolveServerUrl(search: string, envUrl: string | undefined): string {
  const fromQuery = new URLSearchParams(search).get("server");
  if (fromQuery) return fromQuery;
  if (envUrl) return envUrl;
  return DEFAULT_SERVER_URL;
}

/** Durée d'un tick serveur, en millisecondes. Un `move` est envoyé par tick pendant le déplacement. */
export const TICK_MS = 1000 / SERVER_TICK_HZ;

/** Retard de rendu des autres entités : deux intervalles d'instantané, pour toujours en avoir deux encadrants. */
export const INTERPOLATION_DELAY_MS = (2 * 1000) / SNAPSHOT_HZ;

/** Intervalle entre deux `ping`. */
export const PING_INTERVAL_MS = 2000;

/** Nombre maximal de lignes gardées dans le chat. */
export const CHAT_HISTORY = 100;

/** Intervalle minimal entre deux `focus` envoyés (le survol change vite). */
export const FOCUS_MIN_INTERVAL_MS = 150;

/** Délai au-delà duquel une modification d'auto-combat non confirmée par le serveur est abandonnée. */
export const PENDING_CONFIG_TIMEOUT_MS = 3000;

/** Nombre d'emplacements de la barre de compétences. */
export const SKILL_BAR_SLOTS = 9;
