/**
 * Configuration du client.
 *
 * Les constantes marquées « HYPOTHÈSE » ne figurent pas dans `shared/protocol.ts` :
 * elles sont nécessaires à la prédiction locale et attendent une décision du pilotage
 * (voir `client/NOTES-PROTOCOLE.md`).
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

/** HYPOTHÈSE : vitesse de déplacement d'un joueur, en tuiles par seconde. */
export const PLAYER_SPEED = 4;

/** HYPOTHÈSE : rayon de collision d'une entité, en tuiles (collision contre tuiles et bords uniquement). */
export const ENTITY_RADIUS = 0.3;

/** Retard de rendu des autres entités : deux intervalles d'instantané, pour toujours en avoir deux encadrants. */
export const INTERPOLATION_DELAY_MS = (2 * 1000) / SNAPSHOT_HZ;

/** Intervalle entre deux `ping`. */
export const PING_INTERVAL_MS = 2000;

/** Nombre maximal de lignes gardées dans le chat. */
export const CHAT_HISTORY = 100;
