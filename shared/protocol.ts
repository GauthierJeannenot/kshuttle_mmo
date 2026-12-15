/**
 * Contrat de protocole client <-> serveur.
 *
 * Ce fichier fait foi. Seule la session de pilotage le modifie :
 * un chantier qui a besoin d'un changement le demande au pilotage.
 *
 * Principes :
 * - Transport : WebSocket, messages JSON (un objet par trame).
 * - Le serveur fait autorité : le client n'envoie que des intentions.
 * - Toute position est en unités de monde (1 tuile = 1 unité), origine en haut à gauche.
 */

export const PROTOCOL_VERSION = 1;

/** Fréquence de simulation du serveur. */
export const SERVER_TICK_HZ = 20;
/** Fréquence d'envoi des instantanés de zone aux clients. */
export const SNAPSHOT_HZ = 10;

export type EntityId = string;
export type ZoneId = string;

export interface Vec2 {
  x: number;
  y: number;
}

export type EntityKind = "player" | "monster" | "npc";

export interface EntityState {
  id: EntityId;
  kind: EntityKind;
  name: string;
  pos: Vec2;
  /** Direction de regard, en radians. */
  facing: number;
  hp: number;
  maxHp: number;
}

// ---------------------------------------------------------------------------
// Client -> serveur
// ---------------------------------------------------------------------------

export type ClientMessage =
  | { t: "hello"; protocol: number; name: string; token?: string }
  /** Direction de déplacement voulue (vecteur normalisé ou nul). `seq` croît à chaque envoi. */
  | { t: "move"; seq: number; dir: Vec2 }
  | { t: "attack"; target: EntityId }
  | { t: "chat"; text: string }
  | { t: "ping"; clientTime: number };

// ---------------------------------------------------------------------------
// Serveur -> client
// ---------------------------------------------------------------------------

export interface ZoneInfo {
  id: ZoneId;
  name: string;
  width: number;
  height: number;
  /** Grille de tuiles, ligne par ligne : 0 = sol, 1 = obstacle. */
  tiles: number[][];
}

export type ServerMessage =
  | {
      t: "welcome";
      protocol: number;
      you: EntityId;
      /** Jeton à renvoyer dans `hello` pour retrouver son personnage. */
      token: string;
      zone: ZoneInfo;
    }
  /** Instantané de la zone. `ackSeq` = dernier `move.seq` traité pour ce client. */
  | { t: "snapshot"; tick: number; ackSeq: number; entities: EntityState[] }
  | { t: "zone_change"; zone: ZoneInfo }
  | { t: "chat"; from: string; text: string }
  | { t: "event"; kind: "damage" | "death" | "respawn"; target: EntityId; amount?: number; source?: EntityId }
  | { t: "pong"; clientTime: number; serverTime: number }
  | { t: "error"; code: "protocol_mismatch" | "bad_message" | "rate_limited" | "server_full"; message: string };
